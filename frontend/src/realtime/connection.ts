import type { BoardAccess, BoardKeys } from './boardKeys'
import {
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
  type ServerMessageType,
} from './messages'

/**
 * Where the connection is right now. `closed` covers both waiting to
 * retry after a drop and being closed for good with `close()`. `refused` means
 * the server turned this link away, so there is no point in retrying.
 */
export type ConnectionStatus = 'connecting' | 'open' | 'closed' | 'refused'

/** One shared WebSocket connection to a board, returned by `connectToBoard`. */
export interface BoardConnection {
  /**
   * Sends a message to the server as JSON. Messages sent while the
   * connection is not open are dropped, not queued. A `change` is also
   * dropped unless this page has edit access.
   */
  send(message: ClientMessage): void

  /**
   * Calls `handler` with every valid server message of the given type.
   * Handlers stay subscribed across reconnects.
   *
   * @returns A function that unsubscribes the handler.
   */
  on<T extends ServerMessageType>(
    type: T,
    handler: (message: Extract<ServerMessage, { type: T }>) => void,
  ): () => void

  /** Returns the current status. */
  status(): ConnectionStatus

  /**
   * Calls `handler` each time the status changes. It is not called with
   * the current status when it subscribes.
   *
   * @returns A function that unsubscribes the handler.
   */
  onStatus(handler: (status: ConnectionStatus) => void): () => void

  /**
   * Returns the id the server gave this tab in its `welcome` message, or
   * `null` before the welcome arrives and after the connection drops.
   */
  clientId(): string | null

  /**
   * Returns what this page may do, or `null` before the first `welcome` and
   * after a refusal. It is kept while reconnecting.
   */
  access(): BoardAccess | null

  /**
   * Calls `handler` each time access changes, not with the current value.
   *
   * @returns A function that unsubscribes the handler.
   */
  onAccess(handler: (access: BoardAccess | null) => void): () => void

  /** Closes the socket and stops retrying. The connection can't be reopened. */
  close(): void
}

/** Builds the `/ws?board=<id>` URL on the page's host, with `wss:` on https. */
function socketUrl(boardId: string): string {
  const url = new URL('/ws', window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('board', boardId)
  return url.toString()
}

/**
 * Calls a subscriber, logging anything it throws so one broken handler
 * can't stop the others or the retry loop.
 */
function callSafely<T>(handler: (value: T) => void, value: T) {
  try {
    handler(value)
  } catch (error) {
    console.error(error)
  }
}

// After a drop, wait 1s, then 2s, then 5s before every later attempt.
const RETRY_DELAYS_MS = [1000, 2000, 5000]

// Sent by the server when a key doesn't open the board (docs/protocol.md).
const CLOSE_ACCESS_REFUSED = 4003

/**
 * Opens a WebSocket connection to a board and keeps it open.
 *
 * Connecting starts straight away. If the socket drops, it retries after
 * 1s, then 2s, then every 5s. The delays start over once the server
 * sends `welcome` again.
 * Retrying only stops when `close()` is called or the server refuses access.
 *
 * @param boardId The board to join, sent as `?board=` on the socket URL.
 * @param keys Chooses the key to present. It is sent in the first message, not
 * in the URL, because servers and proxies often log URLs.
 */
export function connectToBoard(
  boardId: string,
  keys: BoardKeys,
): BoardConnection {
  let socket: WebSocket | null = null
  let status: ConnectionStatus = 'connecting'
  let clientId: string | null = null
  let access: BoardAccess | null = null

  let failedAttempts = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let closedByUser = false

  type Handler = (message: ServerMessage) => void
  const handlers = new Map<ServerMessageType, Set<Handler>>()
  const statusHandlers = new Set<(status: ConnectionStatus) => void>()
  const accessHandlers = new Set<(access: BoardAccess | null) => void>()

  // Returns false if a status handler called close(), so callers can stop.
  function setStatus(next: ConnectionStatus): boolean {
    if (next !== status) {
      status = next
      // Copy first, so a handler that unsubscribes doesn't skip the next one.
      for (const handler of [...statusHandlers]) {
        // If a handler changed the status, the later handlers have already been
        // told the newer one, so stop here instead of sending them this old status.
        if (status !== next) break
        callSafely(handler, next)
      }
    }
    return !closedByUser
  }

  function setAccess(next: BoardAccess | null) {
    access = next
    for (const handler of [...accessHandlers]) callSafely(handler, next)
  }

  function connect() {
    if (!setStatus('connecting')) return
    const ws = new WebSocket(socketUrl(boardId))
    socket = ws

    ws.onopen = () => {
      if (closedByUser) return
      ws.send(JSON.stringify(keys.hello()))
      setStatus('open')
    }

    ws.onmessage = (event) => {
      if (closedByUser || typeof event.data !== 'string') return

      const message: ServerMessage | null = parseServerMessage(event.data)
      if (message === null) return
      if (message.type === 'welcome') {
        clientId = message.clientId
        // The server accepted us, so the next drop starts at 1 second again.
        // Resetting on open instead would retry every second against a
        // server that opens the socket and then rejects it.
        failedAttempts = 0
        setAccess(keys.accepted(message))
      }

      const subscribers = handlers.get(message.type)
      if (!subscribers) return
      for (const handler of [...subscribers]) callSafely(handler, message)
    }

    ws.onclose = (event) => {
      if (closedByUser) return
      socket = null
      clientId = null
      if (event.code === CLOSE_ACCESS_REFUSED) {
        setAccess(null)
        setStatus('refused')
        return
      }
      if (!setStatus('closed')) return

      // delay for reconnecting
      const delay =
        RETRY_DELAYS_MS[Math.min(failedAttempts, RETRY_DELAYS_MS.length - 1)]
      failedAttempts += 1
      retryTimer = setTimeout(connect, delay)
    }
  }

  connect()

  return {
    send(message) {
      if (status !== 'open' || socket === null) return
      // The server refuses these too. Scene sync can send without checking.
      if (message.type === 'change' && access?.level !== 'edit') return
      socket.send(JSON.stringify(message))
    },

    on(type, handler) {
      // Safe: onmessage only calls a handler with messages of its own type.
      const typedHandler = handler as Handler
      const subscribers = handlers.get(type) ?? new Set<Handler>()
      // If type already exists in handlers then it does nothing
      handlers.set(type, subscribers)
      subscribers.add(typedHandler)

      // returns unsubscribe function
      return () => {
        subscribers.delete(typedHandler)
      }
    },
    status: () => status,
    onStatus(handler) {
      statusHandlers.add(handler)

      // unsubscribe function
      return () => {
        statusHandlers.delete(handler)
      }
    },
    clientId: () => clientId,
    access: () => access,
    onAccess(handler) {
      accessHandlers.add(handler)
      return () => {
        accessHandlers.delete(handler)
      }
    },
    close() {
      closedByUser = true
      clearTimeout(retryTimer)
      socket?.close()
      socket = null
      // Clear before notifying, so a handler reacting to closed sees null.
      clientId = null
      setStatus('closed')
    },
  }
}
