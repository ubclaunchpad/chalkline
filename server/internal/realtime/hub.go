package realtime

import (
	"context"
	"crypto/rand"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// helloTimeout is how long a new connection may take to send its hello.
const helloTimeout = 10 * time.Second

type Hub struct {
	clients           sync.WaitGroup
	store             PersistenceStore
	persistenceConfig PersistenceConfig
	workerCtx         context.Context
	cancelWorkers     context.CancelFunc
	workers           sync.WaitGroup
	helloTimeout      time.Duration
	admissions        sync.WaitGroup // Connections that have not joined a room yet.
	closing           bool
	mu                sync.Mutex
	rooms             map[string]*Room        // board ID → room
	admitting         map[*admission]struct{} // The same connections as admissions.
}

func NewHub() *Hub {
	return &Hub{
		rooms:        make(map[string]*Room),
		admitting:    make(map[*admission]struct{}),
		helloTimeout: helloTimeout,
	}
}

// admission is a connection that has not joined a room yet. It may be using the
// database, so Shutdown has to stop it and wait for it.
type admission struct {
	cancel context.CancelFunc
}

// admit starts tracking a connection, or reports false if the server is
// shutting down. The returned function ends tracking and may be called twice.
func (h *Hub) admit(cancel context.CancelFunc) (func(), bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closing {
		return nil, false
	}
	a := &admission{cancel: cancel}
	h.admitting[a] = struct{}{}
	h.admissions.Add(1)
	return sync.OnceFunc(func() {
		h.mu.Lock()
		delete(h.admitting, a)
		h.mu.Unlock()
		h.admissions.Done()
	}), true
}

// HandleWebSocket opens the socket, waits for the browser's hello and decides
// access. Only then does it load the board and join its room.
func (h *Hub) HandleWebSocket(w http.ResponseWriter, r *http.Request) {
	boardID := r.URL.Query().Get("board")
	if err := validateBoardID(boardID); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	admitted, ok := h.admit(cancel)
	if !ok {
		http.Error(w, "server is shutting down", http.StatusServiceUnavailable)
		return
	}
	defer admitted()
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	// closeWith ends tracking first, because closing waits for the browser to
	// answer and Shutdown should not wait for that.
	closeWith := func(code websocket.StatusCode, reason string) {
		admitted()
		_ = conn.Close(code, reason)
	}

	// For this one message the library's limit is enough: it closes the
	// connection if the message is too large.
	conn.SetReadLimit(maxHelloBytes)
	helloCtx, stopWaiting := context.WithTimeout(ctx, h.helloTimeout)
	kind, data, err := conn.Read(helloCtx)
	stopWaiting()
	if err != nil {
		return
	}
	presented, err := parseHello(kind, data)
	if err != nil {
		closeWith(closeInvalidHello, err.Error())
		return
	}
	// The library's read limit closes oversized connections. Our reader instead
	// bounds allocation, replies with an error, and drains the rejected message.
	conn.SetReadLimit(-1)

	granted := grant{access: accessEdit} // Without a store there are no keys to check.
	if h.store != nil {
		dbCtx, stopDB := context.WithTimeout(ctx, h.persistenceConfig.DBTimeout)
		granted, err = decideAccess(dbCtx, h.store, boardID, presented)
		stopDB()
		if errors.Is(err, errAccessRefused) {
			slog.Info("connection refused", "board", boardID)
			closeWith(closeAccessRefused, "access refused")
			return
		}
		var room *Room
		if err == nil {
			room, err = h.reserve(ctx, boardID)
		}
		if err != nil {
			if ctx.Err() == nil { // Otherwise the browser left or the server is stopping.
				slog.Warn("board unavailable", "board", boardID)
				closeWith(closeUnavailable, "board unavailable")
			}
			return
		}
		defer h.releaseReservation(boardID, room)
	}

	client := newClient("c_"+rand.Text(), conn, cancel)
	client.access = granted.access
	// Queue welcome before making the client visible to broadcasters. Its single
	// writer will send this first, even if someone broadcasts during the join.
	client.enqueue(welcomeMessage(client.id, granted))
	room := h.join(boardID, client)
	admitted() // From here, Shutdown finds the client through its room.
	if room == nil {
		return
	}
	defer h.leave(boardID, room, client)

	// The handler stays alive for this connection. Only this handler removes the
	// membership, so read and write failures cannot announce two departures.
	client.run(ctx, room)
}

func (h *Hub) join(boardID string, client *Client) *Room {
	// Always acquire hub then room when both are needed. Keeping lookup and
	// registration together prevents joining a room that was just deleted.
	// The snapshot is queued under the room lock, so no change is missed
	// between the snapshot and later broadcasts (G2).
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closing {
		return nil
	}
	room := h.rooms[boardID]
	if room == nil {
		room = &Room{clients: make(map[string]*Client), scene: newScene()}
		h.rooms[boardID] = room
	}
	room.mu.Lock()
	defer room.mu.Unlock()
	client.enqueue(snapshotMessage(room.scene.snapshot()))
	room.clients[client.id] = client
	h.clients.Add(1)
	// Includes the newcomer, whose welcome and snapshot are already queued first.
	room.broadcastRosterLocked()
	return room // A pointer: every client uses the same Room, including its mutex.
}

func (h *Hub) leave(boardID string, room *Room, client *Client) {
	msg := lifecycleMessage("leave", client.id)
	h.mu.Lock()
	defer h.mu.Unlock()
	room.mu.Lock()
	defer room.mu.Unlock()
	delete(room.clients, client.id)
	h.clients.Done()
	room.broadcastLocked(client, msg)
	if len(room.clients) == 0 && room.persistence == nil {
		delete(h.rooms, boardID)
		return
	}
	room.signalPersistence()
	// A client whose roster marker is still queued from an earlier change gets
	// this newer roster at that earlier position, possibly before this leave.
	room.broadcastRosterLocked()
}
