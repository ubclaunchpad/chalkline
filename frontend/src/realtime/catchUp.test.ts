import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  trackCatchUp,
  type BoardReadiness,
  type SceneReceiver,
} from './catchUp'
import { connectToBoard, type BoardConnection } from './connection'
import { fakeBoardKeys, FakeWebSocket } from './fakeWebSocket'

type Elements = readonly OrderedExcalidrawElement[]

// Only the fields the version rule and ordering read.
const element = (id: string, version = 1, isDeleted = false) =>
  ({
    id,
    version,
    versionNonce: 1,
    index: id,
    isDeleted,
  }) as unknown as OrderedExcalidrawElement

function latestSocket(): FakeWebSocket {
  const socket = FakeWebSocket.instances.at(-1)
  if (!socket) throw new Error('no socket was opened')
  return socket
}

// Opens the socket and sends welcome, as the server does on every join.
function serverAccepts(socket: FakeWebSocket) {
  socket.serverOpens()
  socket.serverSends({ type: 'welcome', clientId: 'c_1', access: 'edit' })
}

function recordingReceiver() {
  const calls: ['snapshot' | 'change', Elements][] = []
  const receiver: SceneReceiver = {
    applySnapshot: (elements) => calls.push(['snapshot', elements]),
    applyChange: (elements) => calls.push(['change', elements]),
  }
  return { receiver, calls }
}

let connection: BoardConnection

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('window', { location: { href: 'http://localhost:5173/' } })
  connection = connectToBoard('demo', fakeBoardKeys)
})

afterEach(() => {
  connection.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('trackCatchUp readiness', () => {
  it('is refused, not reconnecting, when the server turns the link away', () => {
    const catchUp = trackCatchUp(connection)
    const socket = latestSocket()
    serverAccepts(socket)
    catchUp.attach(recordingReceiver().receiver)
    socket.serverSends({ type: 'snapshot', elements: [] })

    socket.serverRefuses()

    expect(catchUp.readiness()).toBe('refused')
  })

  it('stays catching up after open and welcome until a snapshot is applied', () => {
    const catchUp = trackCatchUp(connection)
    const { receiver } = recordingReceiver()
    catchUp.attach(receiver)

    expect(catchUp.readiness()).toBe('connecting')
    serverAccepts(latestSocket())
    expect(catchUp.readiness()).toBe('catching-up')

    latestSocket().serverSends({ type: 'snapshot', elements: [] })
    expect(catchUp.readiness()).toBe('ready')
  })

  it('reports every change to subscribers', () => {
    const catchUp = trackCatchUp(connection)
    catchUp.attach(recordingReceiver().receiver)
    const seen: BoardReadiness[] = []
    catchUp.onReadiness((readiness) => seen.push(readiness))

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [] })
    latestSocket().serverDrops()
    vi.advanceTimersByTime(1000)
    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [] })

    expect(seen).toEqual([
      'catching-up',
      'ready',
      'reconnecting',
      'catching-up',
      'ready',
    ])
  })

  it('still tells every subscriber when one of them throws', () => {
    const catchUp = trackCatchUp(connection)
    catchUp.attach(recordingReceiver().receiver)
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    const seen: BoardReadiness[] = []
    catchUp.onReadiness(() => {
      throw new Error('broken subscriber')
    })
    catchUp.onReadiness((readiness) => seen.push(readiness))

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [] })

    expect(seen).toEqual(['catching-up', 'ready'])
    expect(catchUp.readiness()).toBe('ready')
    expect(consoleError).toHaveBeenCalledTimes(2)
    consoleError.mockRestore()
  })

  it('stays catching up when the snapshot is invalid', () => {
    const catchUp = trackCatchUp(connection)
    const { receiver, calls } = recordingReceiver()
    catchUp.attach(receiver)

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: 'nope' })
    latestSocket().serverSends({ type: 'error', message: 'board is full' })

    expect(catchUp.readiness()).toBe('catching-up')
    expect(calls).toEqual([])
  })

  it('is not ready before an editor has applied the snapshot', () => {
    const catchUp = trackCatchUp(connection)

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [element('a')] })

    expect(catchUp.readiness()).toBe('catching-up')
  })

  it('goes back to connecting if the first socket drops before it is ready', () => {
    const catchUp = trackCatchUp(connection)
    catchUp.attach(recordingReceiver().receiver)

    serverAccepts(latestSocket())
    latestSocket().serverDrops()

    expect(catchUp.readiness()).toBe('connecting')
  })
})

describe('trackCatchUp delivery', () => {
  it('passes the snapshot and later changes to an attached receiver', () => {
    const catchUp = trackCatchUp(connection)
    const { receiver, calls } = recordingReceiver()
    catchUp.attach(receiver)

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [element('a')] })
    latestSocket().serverSends({
      type: 'change',
      from: 'c_2',
      elements: [element('b')],
    })

    expect(calls).toEqual([
      ['snapshot', [element('a')]],
      ['change', [element('b')]],
    ])
  })

  it('holds a snapshot that arrives before the editor, with the changes after it', () => {
    const catchUp = trackCatchUp(connection)

    serverAccepts(latestSocket())
    latestSocket().serverSends({
      type: 'snapshot',
      elements: [element('a'), element('b')],
    })
    latestSocket().serverSends({
      type: 'change',
      from: 'c_2',
      elements: [element('a', 2), element('c')],
    })
    const { receiver, calls } = recordingReceiver()
    catchUp.attach(receiver)

    expect(calls).toEqual([
      ['snapshot', [element('a', 2), element('b'), element('c')]],
    ])
    expect(catchUp.readiness()).toBe('ready')
  })

  it('ignores a change that arrives before any snapshot', () => {
    const catchUp = trackCatchUp(connection)
    const { receiver, calls } = recordingReceiver()
    catchUp.attach(receiver)

    serverAccepts(latestSocket())
    latestSocket().serverSends({
      type: 'change',
      from: 'c_2',
      elements: [element('a')],
    })

    expect(calls).toEqual([])
    expect(catchUp.readiness()).toBe('catching-up')
  })

  it('forgets a held snapshot when its socket drops', () => {
    const catchUp = trackCatchUp(connection)

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [element('old')] })
    latestSocket().serverDrops()
    const { receiver, calls } = recordingReceiver()
    catchUp.attach(receiver)

    expect(calls).toEqual([])
    vi.advanceTimersByTime(1000)
    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [element('new')] })
    expect(calls).toEqual([['snapshot', [element('new')]]])
  })

  it('applies a fresh snapshot after a reconnect', () => {
    const catchUp = trackCatchUp(connection)
    const { receiver, calls } = recordingReceiver()
    catchUp.attach(receiver)

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [element('a')] })
    latestSocket().serverDrops()
    vi.advanceTimersByTime(1000)
    serverAccepts(latestSocket())
    latestSocket().serverSends({
      type: 'snapshot',
      elements: [element('a', 2)],
    })

    expect(calls).toEqual([
      ['snapshot', [element('a')]],
      ['snapshot', [element('a', 2)]],
    ])
  })

  it('gives a re-attached receiver only the changes it missed', () => {
    const catchUp = trackCatchUp(connection)
    const first = recordingReceiver()
    const detach = catchUp.attach(first.receiver)

    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [element('a')] })
    detach()
    latestSocket().serverSends({
      type: 'change',
      from: 'c_2',
      elements: [element('b')],
    })
    const second = recordingReceiver()
    catchUp.attach(second.receiver)

    expect(first.calls).toEqual([['snapshot', [element('a')]]])
    expect(second.calls).toEqual([['change', [element('b')]]])
    expect(catchUp.readiness()).toBe('ready')
  })

  it('delivers nothing after dispose', () => {
    const catchUp = trackCatchUp(connection)
    const { receiver, calls } = recordingReceiver()
    catchUp.attach(receiver)
    const seen: BoardReadiness[] = []
    catchUp.onReadiness((readiness) => seen.push(readiness))

    catchUp.dispose()
    serverAccepts(latestSocket())
    latestSocket().serverSends({ type: 'snapshot', elements: [element('a')] })

    expect(calls).toEqual([])
    expect(seen).toEqual([])
  })
})
