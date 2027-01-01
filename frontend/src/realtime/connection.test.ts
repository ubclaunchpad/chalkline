import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest'
import { connectToBoard } from './connection'
import { fakeBoardKeys, fakeHello, FakeWebSocket } from './fakeWebSocket'

function latestSocket(): FakeWebSocket {
  const socket = FakeWebSocket.instances.at(-1)
  if (!socket) throw new Error('no socket was opened')
  return socket
}

// Checks that a new socket opens after exactly `ms`, not a moment sooner.
function expectRetryAfter(ms: number) {
  const count = FakeWebSocket.instances.length
  vi.advanceTimersByTime(ms - 1)
  expect(FakeWebSocket.instances).toHaveLength(count)
  vi.advanceTimersByTime(1)
  expect(FakeWebSocket.instances).toHaveLength(count + 1)
}

const cursorMessage = {
  type: 'cursor',
  from: 'c_91bd',
  x: 120.5,
  y: 88,
  name: 'Kathy',
  color: '#e03131',
}

const editorWelcome = { type: 'welcome', clientId: 'c_7f3a', access: 'edit' }
const viewerWelcome = { type: 'welcome', clientId: 'c_7f3a', access: 'view' }

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('window', { location: { href: 'http://localhost:5173/' } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('connectToBoard', () => {
  describe('connecting', () => {
    it('opens a socket for the board', () => {
      connectToBoard('abc', fakeBoardKeys)
      expect(latestSocket().url).toBe('ws://localhost:5173/ws?board=abc')
    })

    it('uses wss on https pages', () => {
      vi.stubGlobal('window', { location: { href: 'https://example.com/' } })
      connectToBoard('abc', fakeBoardKeys)
      expect(latestSocket().url).toBe('wss://example.com/ws?board=abc')
    })

    it('is connecting until the socket opens', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      expect(connection.status()).toBe('connecting')
      latestSocket().serverOpens()
      expect(connection.status()).toBe('open')
    })

    it('tells status handlers about each change', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const seen: string[] = []
      connection.onStatus((status) => seen.push(status))

      latestSocket().serverOpens()
      latestSocket().serverDrops()
      vi.advanceTimersByTime(1000)

      expect(seen).toEqual(['open', 'closed', 'connecting'])
    })

    it('stops telling a status handler after it unsubscribes', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const handler = vi.fn()
      const unsubscribe = connection.onStatus(handler)

      unsubscribe()
      latestSocket().serverOpens()

      expect(handler).not.toHaveBeenCalled()
    })
  })

  describe('sending', () => {
    it('sends messages as JSON once open', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()
      latestSocket().serverSends(editorWelcome)

      connection.send({ type: 'change', elements: [] })

      expect(latestSocket().sent).toEqual([
        fakeHello,
        '{"type":"change","elements":[]}',
      ])
    })

    it('ignores messages sent before the socket opens', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      connection.send({ type: 'change', elements: [] })
      expect(latestSocket().sent).toEqual([])
    })

    it('ignores messages sent while waiting to reconnect', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const firstSocket = latestSocket()
      firstSocket.serverOpens()
      firstSocket.serverSends(editorWelcome)
      firstSocket.serverDrops()

      connection.send({ type: 'change', elements: [] })

      expect(firstSocket.sent).toEqual([fakeHello])
    })
  })

  describe('receiving', () => {
    it('passes messages to handlers of that type only', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const onCursor = vi.fn()
      const onLeave = vi.fn()
      connection.on('cursor', onCursor)
      connection.on('leave', onLeave)

      latestSocket().serverSends(cursorMessage)

      expect(onCursor).toHaveBeenCalledWith(cursorMessage)
      expect(onLeave).not.toHaveBeenCalled()
    })

    it('passes each message to every handler of that type', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const first = vi.fn()
      const second = vi.fn()
      connection.on('cursor', first)
      connection.on('cursor', second)

      latestSocket().serverSends(cursorMessage)

      expect(first).toHaveBeenCalledOnce()
      expect(second).toHaveBeenCalledOnce()
    })

    it('stops passing messages after a handler unsubscribes', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const onCursor = vi.fn()
      const unsubscribe = connection.on('cursor', onCursor)

      unsubscribe()
      latestSocket().serverSends(cursorMessage)

      expect(onCursor).not.toHaveBeenCalled()
    })

    it('ignores invalid messages', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const onWelcome = vi.fn()
      connection.on('welcome', onWelcome)

      latestSocket().onmessage?.({ data: 'not json' })
      latestSocket().serverSends({ type: 'welcome' })

      expect(onWelcome).not.toHaveBeenCalled()
      expect(connection.clientId()).toBeNull()
    })

    it('keeps handlers after reconnecting', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const onCursor = vi.fn()
      connection.on('cursor', onCursor)

      latestSocket().serverDrops()
      vi.advanceTimersByTime(1000)
      latestSocket().serverSends(cursorMessage)

      expect(onCursor).toHaveBeenCalledWith(cursorMessage)
    })
  })

  describe('clientId', () => {
    it('is null until the welcome message arrives', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      expect(connection.clientId()).toBeNull()
    })

    it('comes from the welcome message', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverSends({
        type: 'welcome',
        clientId: 'c_7f3a',
        access: 'edit',
      })
      expect(connection.clientId()).toBe('c_7f3a')
    })

    it('is forgotten when the connection drops', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverSends({
        type: 'welcome',
        clientId: 'c_7f3a',
        access: 'edit',
      })
      latestSocket().serverDrops()
      expect(connection.clientId()).toBeNull()
    })

    it('comes from the new welcome message after reconnecting', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverSends({
        type: 'welcome',
        clientId: 'c_7f3a',
        access: 'edit',
      })
      latestSocket().serverDrops()
      vi.advanceTimersByTime(1000)

      latestSocket().serverSends({
        type: 'welcome',
        clientId: 'c_2b8e',
        access: 'edit',
      })

      expect(connection.clientId()).toBe('c_2b8e')
    })
  })

  describe('access', () => {
    it('says hello first on every attempt, before reporting open', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const sentWhenOpen: string[][] = []
      connection.onStatus((status) => {
        if (status === 'open') sentWhenOpen.push([...latestSocket().sent])
      })

      latestSocket().serverOpens()
      latestSocket().serverDrops()
      vi.advanceTimersByTime(1000)
      latestSocket().serverOpens()

      expect(sentWhenOpen).toEqual([[fakeHello], [fakeHello]])
    })

    it('never puts the key in the socket URL', () => {
      vi.stubGlobal('window', {
        location: { href: 'http://localhost:5173/?board=abc#key=secret' },
      })
      connectToBoard('abc', fakeBoardKeys)
      expect(latestSocket().url).toBe('ws://localhost:5173/ws?board=abc')
    })

    it('comes from welcome and is kept while reconnecting', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const seen = vi.fn()
      connection.onAccess(seen)
      expect(connection.access()).toBeNull()

      latestSocket().serverOpens()
      latestSocket().serverSends(viewerWelcome)
      latestSocket().serverDrops()

      expect(connection.access()).toEqual({ level: 'view' })
      expect(seen).toHaveBeenCalledExactlyOnceWith({ level: 'view' })
    })

    it("drops a viewer's changes but sends their cursor", () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()
      latestSocket().serverSends(viewerWelcome)

      connection.send({ type: 'change', elements: [] })
      const cursor = { x: 1, y: 2, name: 'Kathy', color: '#e03131' }
      connection.send({ type: 'cursor', ...cursor })

      expect(latestSocket().sent).toEqual([
        fakeHello,
        JSON.stringify({ type: 'cursor', ...cursor }),
      ])
    })

    it('drops changes made before the server decides', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()
      connection.send({ type: 'change', elements: [] })
      expect(latestSocket().sent).toEqual([fakeHello])
    })

    it('stops for good when access is refused', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()
      latestSocket().serverSends(editorWelcome)

      latestSocket().serverRefuses()
      vi.advanceTimersByTime(60_000)

      expect(connection.status()).toBe('refused')
      expect(connection.access()).toBeNull()
      expect(connection.clientId()).toBeNull()
      expect(FakeWebSocket.instances).toHaveLength(1)
    })

    it.each([1006, 1008, 1009, 1013])('retries after close code %i', (code) => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()
      latestSocket().serverDrops(code)
      expect(connection.status()).toBe('closed')
      expectRetryAfter(1000)
    })
  })

  describe('retrying', () => {
    it('retries after 1s, then 2s, then every 5s', () => {
      connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()

      latestSocket().serverDrops()
      expectRetryAfter(1000)
      latestSocket().serverDrops()
      expectRetryAfter(2000)
      latestSocket().serverDrops()
      expectRetryAfter(5000)
      latestSocket().serverDrops()
      expectRetryAfter(5000)
    })

    it('is closed while waiting to retry', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()
      latestSocket().serverDrops()
      expect(connection.status()).toBe('closed')
    })

    it('starts the delays over once the server welcomes it again', () => {
      connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverDrops()
      expectRetryAfter(1000)
      latestSocket().serverDrops()
      expectRetryAfter(2000)

      latestSocket().serverOpens()
      latestSocket().serverSends({
        type: 'welcome',
        clientId: 'c_7f3a',
        access: 'edit',
      })
      latestSocket().serverDrops()
      expectRetryAfter(1000)
    })

    // A server that accepts the socket and then closes it, for example
    // because it rejects the board, must not be retried every second.
    it('keeps growing the delays when the server drops before welcoming', () => {
      connectToBoard('abc', fakeBoardKeys)

      latestSocket().serverOpens()
      latestSocket().serverDrops()
      expectRetryAfter(1000)
      latestSocket().serverOpens()
      latestSocket().serverDrops()
      expectRetryAfter(2000)
      latestSocket().serverOpens()
      latestSocket().serverDrops()
      expectRetryAfter(5000)
    })

    it('retries for the same board', () => {
      connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverDrops()
      vi.advanceTimersByTime(1000)
      expect(latestSocket().url).toBe('ws://localhost:5173/ws?board=abc')
    })
  })

  describe('close', () => {
    it('closes the socket and reports closed', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()

      connection.close()

      expect(latestSocket().closed).toBe(true)
      expect(connection.status()).toBe('closed')
    })

    it('does not retry after closing', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()

      connection.close()
      vi.advanceTimersByTime(60_000)

      expect(FakeWebSocket.instances).toHaveLength(1)
    })

    it('cancels a retry that is already waiting', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverDrops()

      connection.close()
      vi.advanceTimersByTime(60_000)

      expect(FakeWebSocket.instances).toHaveLength(1)
    })

    it('ignores sends after closing', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      latestSocket().serverOpens()
      latestSocket().serverSends(editorWelcome)

      connection.close()
      connection.send({ type: 'change', elements: [] })

      expect(latestSocket().sent).toEqual([fakeHello])
    })

    it('ignores messages that arrive after closing', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const socket = latestSocket()
      const onCursor = vi.fn()
      connection.on('cursor', onCursor)
      socket.serverOpens()

      connection.close()
      socket.serverSends(cursorMessage)
      socket.serverSends({
        type: 'welcome',
        clientId: 'c_7f3a',
        access: 'edit',
      })

      expect(onCursor).not.toHaveBeenCalled()
      expect(connection.clientId()).toBeNull()
    })

    it('clears a welcomed client ID when explicitly closed', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const socket = latestSocket()
      socket.serverOpens()
      socket.serverSends({
        type: 'welcome',
        clientId: 'c_before_close',
        access: 'edit',
      })
      expect(connection.clientId()).toBe('c_before_close')

      const identitiesOnClose: (string | null)[] = []
      connection.onStatus((status) => {
        if (status === 'closed') identitiesOnClose.push(connection.clientId())
      })

      connection.close()

      expect(connection.status()).toBe('closed')
      expect(connection.clientId()).toBeNull()
      expect(identitiesOnClose).toEqual([null])

      socket.serverSends({
        type: 'welcome',
        clientId: 'c_after_close',
        access: 'edit',
      })
      expect(connection.clientId()).toBeNull()
      vi.advanceTimersByTime(60_000)
      expect(FakeWebSocket.instances).toHaveLength(1)
    })

    it('stays closed if the socket opens after closing', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const socket = latestSocket()

      connection.close()
      socket.serverOpens()

      expect(connection.status()).toBe('closed')
    })

    it('does not send a stale open after a handler closes on open', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      connection.onStatus((status) => {
        if (status === 'open') connection.close()
      })
      const seen: string[] = []
      connection.onStatus((status) => seen.push(status))

      latestSocket().serverOpens()

      expect(connection.status()).toBe('closed')
      expect(seen.at(-1)).toBe(connection.status())
    })

    it('does not retry when a status handler closes on a drop', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      connection.onStatus((status) => {
        if (status === 'closed') connection.close()
      })

      latestSocket().serverOpens()
      latestSocket().serverDrops()
      vi.advanceTimersByTime(60_000)

      expect(FakeWebSocket.instances).toHaveLength(1)
    })

    it('does not open a socket when a status handler closes while reconnecting', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      connection.onStatus((status) => {
        if (status === 'connecting') connection.close()
      })

      latestSocket().serverDrops()
      vi.advanceTimersByTime(1000)

      expect(FakeWebSocket.instances).toHaveLength(1)
      expect(connection.status()).toBe('closed')
    })
  })

  describe('handlers that throw', () => {
    // A thrown error should be logged, not stop the connection working.
    let errorSpy: MockInstance<typeof console.error>

    beforeEach(() => {
      errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('keeps retrying when a status handler throws', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      connection.onStatus(() => {
        throw new Error('broken status handler')
      })

      expect(() => {
        latestSocket().serverDrops()
      }).not.toThrow()
      expectRetryAfter(1000)
    })

    it('still tells other status handlers when one throws', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const handler = vi.fn()
      connection.onStatus(() => {
        throw new Error('broken status handler')
      })
      connection.onStatus(handler)

      latestSocket().serverOpens()

      expect(handler).toHaveBeenCalledWith('open')
    })

    it('still passes messages to other handlers when one throws', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const handler = vi.fn()
      connection.on('cursor', () => {
        throw new Error('broken cursor handler')
      })
      connection.on('cursor', handler)

      expect(() => {
        latestSocket().serverSends(cursorMessage)
      }).not.toThrow()
      expect(handler).toHaveBeenCalledWith(cursorMessage)
    })

    it('logs the error', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const error = new Error('broken status handler')
      connection.onStatus(() => {
        throw error
      })

      latestSocket().serverOpens()

      expect(errorSpy).toHaveBeenCalledWith(error)
    })
  })

  describe('a full session', () => {
    // Follows the order a real server uses: open, then welcome, then
    // messages. The focused tests above check each step on its own.
    it('reconnects with a new identity and keeps subscribers until closed', () => {
      const connection = connectToBoard('abc', fakeBoardKeys)
      const statuses: string[] = []
      connection.onStatus((status) => statuses.push(status))
      const onCursor = vi.fn()
      connection.on('cursor', onCursor)

      // First connection: open, welcome, then send and receive.
      const firstSocket = latestSocket()
      firstSocket.serverOpens()
      firstSocket.serverSends({
        type: 'welcome',
        clientId: 'c_first',
        access: 'edit',
      })
      expect(connection.clientId()).toBe('c_first')

      connection.send({ type: 'change', elements: [] })
      expect(firstSocket.sent).toEqual([
        fakeHello,
        '{"type":"change","elements":[]}',
      ])
      firstSocket.serverSends(cursorMessage)
      expect(onCursor).toHaveBeenCalledTimes(1)

      // Unexpected drop: identity is forgotten and a retry is scheduled.
      firstSocket.serverDrops()
      expect(connection.status()).toBe('closed')
      expect(connection.clientId()).toBeNull()
      expectRetryAfter(1000)

      // Second connection: new identity, same subscribers.
      const secondSocket = latestSocket()
      expect(secondSocket).not.toBe(firstSocket)
      secondSocket.serverOpens()
      secondSocket.serverSends({
        type: 'welcome',
        clientId: 'c_second',
        access: 'edit',
      })
      expect(connection.clientId()).toBe('c_second')

      secondSocket.serverSends(cursorMessage)
      expect(onCursor).toHaveBeenCalledTimes(2)
      connection.send({ type: 'change', elements: [] })
      expect(secondSocket.sent).toEqual([
        fakeHello,
        '{"type":"change","elements":[]}',
      ])

      // Explicit close: socket closed, identity cleared, no more retries.
      connection.close()
      expect(secondSocket.closed).toBe(true)
      expect(connection.clientId()).toBeNull()
      vi.advanceTimersByTime(60_000)
      expect(FakeWebSocket.instances).toHaveLength(2)

      expect(statuses).toEqual([
        'open',
        'closed',
        'connecting',
        'open',
        'closed',
      ])
    })
  })
})
