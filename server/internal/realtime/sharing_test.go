package realtime

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/ubclaunchpad/chalkline/server/internal/store"
)

// openSocket opens a connection and sends first, without expecting a welcome.
func openSocket(t *testing.T, url string, first message) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.CloseNow() })
	if first.data != nil {
		send(t, conn, first)
	}
	return conn
}

// expectClose fails if the server sends anything before closing with want.
func expectClose(t *testing.T, conn *websocket.Conn, want websocket.StatusCode) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	_, data, err := conn.Read(ctx)
	if err == nil {
		t.Fatalf("received %s, want close code %d", data, want)
	}
	if ctx.Err() != nil {
		t.Fatal("the connection stayed open")
	}
	if got := websocket.CloseStatus(err); got != want {
		t.Fatalf("close code = %d (%v), want %d", got, err, want)
	}
}

type welcome struct {
	Type     string `json:"type"`
	ClientID string `json:"clientId"`
	Access   string `json:"access"`
	ViewKey  string `json:"viewKey"`
}

// enter joins a board and reads up to its first roster.
func enter(t *testing.T, url string, first message) (*websocket.Conn, welcome) {
	t.Helper()
	conn := openSocket(t, url, first)
	var w welcome
	if err := json.Unmarshal(receive(t, conn).data, &w); err != nil || w.Type != "welcome" {
		t.Fatalf("expected welcome, got %+v (%v)", w, err)
	}
	receive(t, conn) // snapshot
	receiveParticipants(t, conn)
	return conn, w
}

func TestInvalidHelloIsClosed(t *testing.T) {
	_, url, _ := startServer(t)
	good := testClaim
	text := func(s string) message { return message{kind: websocket.MessageText, data: []byte(s)} }
	for name, first := range map[string]message{
		"change first":  changeMessage("too early"),
		"not JSON":      text("hello"),
		"null":          text("null"),
		"neither field": text(`{"type":"hello"}`),
		"both fields":   text(`{"type":"hello","key":"` + good + `","claim":"` + good + `"}`),
		"null key":      text(`{"type":"hello","key":null}`),
		"number key":    text(`{"type":"hello","key":1}`),
		"null claim":    text(`{"type":"hello","claim":null}`),
		"damaged claim": claimHello(good[1:]),
		"binary":        {kind: websocket.MessageBinary, data: claimHello(good).data},
	} {
		t.Run(name, func(t *testing.T) {
			expectClose(t, openSocket(t, url+"a", first), closeInvalidHello)
		})
	}
}

func TestHelloSizeLimit(t *testing.T) {
	_, url, _ := startServer(t)
	padded := func(size int) message {
		msg := claimHello(testClaim)
		msg.data = append(msg.data, bytes.Repeat([]byte(" "), size-len(msg.data))...)
		return msg
	}
	enter(t, url+"a", padded(maxHelloBytes))
	expectClose(t, openSocket(t, url+"a", padded(maxHelloBytes+1)), websocket.StatusMessageTooBig)
}

func TestSilentConnectionIsDropped(t *testing.T) {
	h, err := NewPersistentHub(newMemoryPersistence(), DefaultPersistenceConfig())
	if err != nil {
		t.Fatal(err)
	}
	h.helloTimeout = 50 * time.Millisecond
	server := httptest.NewServer(http.HandlerFunc(h.HandleWebSocket))
	defer server.Close()
	// -1 means the connection ended without a close message.
	expectClose(t, openSocket(t, "ws"+strings.TrimPrefix(server.URL, "http")+"/?board=a", message{}), -1)
}

func TestHelloAfterJoiningIsInvalid(t *testing.T) {
	_, url, _ := startServer(t)
	conn, _ := enter(t, url+"a", claimHello(testClaim))
	send(t, conn, claimHello(testClaim))
	if msg := receive(t, conn); !strings.Contains(string(msg.data), codeInvalidMessage) {
		t.Fatalf("got %s, want %s", msg.data, codeInvalidMessage)
	}
}

func TestViewerCannotChangeTheBoard(t *testing.T) {
	h, url := persistentServer(t, newMemoryPersistence(), DefaultPersistenceConfig())
	editor, editorWelcome := enter(t, url+"a", claimHello(testClaim))
	if editorWelcome.Access != "edit" || editorWelcome.ViewKey == "" {
		t.Fatalf("creator's welcome = %+v, want edit access and a view key", editorWelcome)
	}
	viewer, viewerWelcome := enter(t, url+"a", keyHello(editorWelcome.ViewKey))
	if viewerWelcome.Access != "view" || viewerWelcome.ViewKey != "" {
		t.Fatalf("viewer's welcome = %+v, want view access only", viewerWelcome)
	}
	receiveParticipants(t, editor)

	send(t, viewer, elementChange("sneaky", 1, 1, false, "x", "batch-1"))
	var refusal struct{ Type, Code, BatchID string }
	if err := json.Unmarshal(receive(t, viewer).data, &refusal); err != nil {
		t.Fatal(err)
	}
	if refusal.Type != "error" || refusal.Code != codeForbidden || refusal.BatchID != "batch-1" {
		t.Fatalf("viewer's change got %+v, want forbidden with its batchId", refusal)
	}

	// The cursor is the next thing the editor sees, so the change reached nobody.
	send(t, viewer, message{kind: websocket.MessageText, data: []byte(`{"type":"cursor","x":1,"y":2}`)})
	if msg := receive(t, editor); !strings.Contains(string(msg.data), `"cursor"`) {
		t.Fatalf("editor received %s, want only the viewer's cursor", msg.data)
	}
	send(t, editor, changeMessage("live"))
	if got, _ := receiveChange(t, viewer); got != "live" {
		t.Fatalf("viewer received %q, want the editor's change", got)
	}

	h.mu.Lock()
	room := h.rooms["a"]
	h.mu.Unlock()
	room.mu.Lock()
	defer room.mu.Unlock()
	if _, saved := room.scene.elements["sneaky"]; saved || len(room.scene.elements) != 1 {
		t.Fatalf("board has %d elements, want only the editor's", len(room.scene.elements))
	}
}

func TestViewKeyNeverGainsEditAccess(t *testing.T) {
	m := newMemoryPersistence()
	_, url := persistentServer(t, m, DefaultPersistenceConfig())
	_, creator := enter(t, url+"a", claimHello(testClaim))
	for range 3 {
		conn, w := enter(t, url+"a", keyHello(creator.ViewKey))
		if w.Access != "view" {
			t.Fatalf("reconnecting gave %q access", w.Access)
		}
		_ = conn.CloseNow()
	}
	expectClose(t, openSocket(t, url+"a", claimHello(creator.ViewKey)), closeAccessRefused)
	expectClose(t, openSocket(t, url+"a", keyHello(testKey(9).encode())), closeAccessRefused)
	expectClose(t, openSocket(t, url+"a", keyHello("")), closeAccessRefused)

	// A link to a board that is gone must not make its holder the creator.
	expectClose(t, openSocket(t, url+"gone", keyHello(creator.ViewKey)), closeAccessRefused)
	if _, err := m.LookupKeys(t.Context(), "gone"); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("a refused link created a board: %v", err)
	}
}

func TestBoardsWithoutKeysStayOpen(t *testing.T) {
	m := newMemoryPersistence()
	m.scenes["old"] = store.Snapshot{Elements: json.RawMessage(`[]`)}
	_, url := persistentServer(t, m, DefaultPersistenceConfig())
	for _, board := range []string{"old", demoBoardID} {
		for _, first := range []message{claimHello(testClaim), keyHello(testKey(9).encode()), keyHello("damaged")} {
			if _, w := enter(t, url+board, first); w.Access != "edit" || w.ViewKey != "" {
				t.Errorf("%s: %s gave %+v, want edit access and no key", board, first.data, w)
			}
		}
	}
	if len(m.keys) != 0 {
		t.Errorf("open boards were given keys: %d", len(m.keys))
	}

	if _, w := enter(t, url+"new", claimHello(testClaim)); w.ViewKey == "" || len(m.keys) != 1 {
		t.Errorf("a new board has no keys: %+v", w)
	}
}

func TestKeysStayOutOfMessagesAndLogs(t *testing.T) {
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(previous) })

	h, url := persistentServer(t, newMemoryPersistence(), DefaultPersistenceConfig())
	wrong := testKey(9)
	expectNoKey := func(where, text string, keys ...boardKey) {
		t.Helper()
		for _, k := range keys {
			for _, secret := range []string{
				k.encode(), hex.EncodeToString(k[:]), hex.EncodeToString(k.hash()),
				base64.StdEncoding.EncodeToString(k.hash()), base64.RawURLEncoding.EncodeToString(k.hash()),
			} {
				if strings.Contains(text, secret) {
					t.Errorf("%s contains a key or its hash: %s", where, text)
				}
			}
		}
	}

	edit := testKey(7)
	for _, first := range []message{claimHello(edit.encode()), keyHello(edit.encode()), keyHello(viewKeyFor(edit, "a").encode())} {
		conn := openSocket(t, url+"a", first)
		for range 3 { // welcome, snapshot, participants
			expectNoKey("server message", string(receive(t, conn).data), edit)
		}
		_ = conn.CloseNow()
		waitForEmptyHub(t, h)
	}
	refused := openSocket(t, url+"a", keyHello(wrong.encode()))
	expectClose(t, refused, closeAccessRefused)

	if err := h.Shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(logs.String(), "connection refused") {
		t.Fatalf("the refusal was not logged: %s", logs.String())
	}
	expectNoKey("log", logs.String(), edit, viewKeyFor(edit, "a"), wrong)
}

type failingKeys struct{ PersistenceStore }

func (failingKeys) LookupKeys(context.Context, string) (store.KeyHashes, error) {
	return store.KeyHashes{}, errors.New("database down")
}

func TestKeyLookupFailureAsksBrowserToRetry(t *testing.T) {
	_, url := persistentServer(t, failingKeys{newMemoryPersistence()}, DefaultPersistenceConfig())
	expectClose(t, openSocket(t, url+"a", keyHello(testClaim)), closeUnavailable)
}

// stuckKeys never answers, so only cancellation ends a lookup.
type stuckKeys struct {
	PersistenceStore
	entered chan struct{}
}

func (s stuckKeys) LookupKeys(ctx context.Context, _ string) (store.KeyHashes, error) {
	close(s.entered)
	<-ctx.Done()
	return store.KeyHashes{}, ctx.Err()
}

func TestShutdownStopsConnectionsThatHaveNotJoined(t *testing.T) {
	for _, stage := range []string{"waiting for hello", "looking up keys"} {
		t.Run(stage, func(t *testing.T) {
			cfg := DefaultPersistenceConfig()
			cfg.DBTimeout = time.Minute
			s := stuckKeys{newMemoryPersistence(), make(chan struct{})}
			h, url := persistentServer(t, s, cfg)
			var first message
			if stage == "looking up keys" {
				first = keyHello(testClaim)
			}
			conn := openSocket(t, url+"a", first)
			if first.data != nil {
				awaitCall(t, s.entered)
			}

			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
			defer cancel()
			if err := h.Shutdown(ctx); err != nil {
				t.Fatalf("shutdown waited for a connection that had not joined: %v", err)
			}
			h.mu.Lock()
			left := len(h.admitting)
			h.mu.Unlock()
			if left != 0 {
				t.Fatalf("%d connections still tracked after shutdown", left)
			}
			expectClose(t, conn, -1)

			_, response, err := websocket.Dial(ctx, url+"a", nil)
			if err == nil || response == nil || response.StatusCode != http.StatusServiceUnavailable {
				t.Fatalf("connected during shutdown: %v", err)
			}
		})
	}
}
