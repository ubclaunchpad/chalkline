import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSceneSyncController,
  type EditorLoadApi,
  SCENE_SEND_INTERVAL_MS,
  type SceneSyncApi,
  whenEditorLoaded,
} from './useSceneSync'

vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: {
    NEVER: 'NEVER',
  },
}))

type RectangleElement = Extract<OrderedExcalidrawElement, { type: 'rectangle' }>
type Mutable<T> = { -readonly [Key in keyof T]: T[Key] }

const rectangle = ({
  id,
  index = id,
  version = 1,
  versionNonce = 1,
  isDeleted = false,
  x = 0,
}: {
  id: string
  index?: string
  version?: number
  versionNonce?: number
  isDeleted?: boolean
  x?: number
}): RectangleElement => ({
  id,
  type: 'rectangle',
  x,
  y: 0,
  width: 100,
  height: 100,
  angle: 0,
  strokeColor: '#1b1b1f',
  backgroundColor: 'transparent',
  fillStyle: 'solid',
  strokeWidth: 1,
  strokeStyle: 'solid',
  roundness: null,
  roughness: 1,
  opacity: 100,
  seed: 1,
  version,
  versionNonce,
  index: index as RectangleElement['index'],
  isDeleted,
  groupIds: [],
  frameId: null,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
})

interface Update {
  elements: readonly OrderedExcalidrawElement[]
  captureUpdate: 'NEVER'
}

const setup = (initialElements: readonly OrderedExcalidrawElement[]) => {
  let scene = initialElements
  const sent: (readonly OrderedExcalidrawElement[])[] = []
  const updates: Update[] = []

  const api: SceneSyncApi = {
    getSceneElementsIncludingDeleted: () => scene,
    updateScene(update) {
      updates.push(update)
      scene = update.elements
    },
  }

  const controller = createSceneSyncController({
    api,
    send: (elements) => {
      sent.push(elements)
    },
  })

  return {
    controller,
    sent,
    updates,
    receive(elements: readonly OrderedExcalidrawElement[]) {
      controller.applyChange(elements)
    },
    receiveSnapshot(elements: readonly OrderedExcalidrawElement[]) {
      controller.applySnapshot(elements)
    },
    scene: () => scene,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('createSceneSyncController', () => {
  it(`sends only the element that changed after ${String(SCENE_SEND_INTERVAL_MS)} ms`, () => {
    const first = rectangle({ id: 'first' })
    const second = rectangle({ id: 'second' })
    const changedFirst = rectangle({ id: 'first', version: 2, x: 20 })
    const sync = setup([first, second])

    sync.controller.onSceneChange([changedFirst, second])

    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS - 1)
    expect(sync.sent).toEqual([])
    vi.advanceTimersToNextTimer()
    expect(sync.sent).toEqual([[changedFirst]])
  })

  it('batches the newest revisions of every changed element', () => {
    const first = rectangle({ id: 'first' })
    const second = rectangle({ id: 'second' })
    const firstEdit = rectangle({ id: 'first', version: 2, x: 10 })
    const latestFirstEdit = rectangle({ id: 'first', version: 3, x: 20 })
    const secondEdit = rectangle({ id: 'second', version: 2, x: 30 })
    const sync = setup([first, second])

    sync.controller.onSceneChange([firstEdit, second])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS / 2)
    sync.controller.onSceneChange([latestFirstEdit, secondEdit])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS / 2)

    expect(sync.sent).toEqual([[latestFirstEdit, secondEdit]])
  })

  it(`keeps consecutive sends at least ${String(SCENE_SEND_INTERVAL_MS)} ms apart`, () => {
    const original = rectangle({ id: 'shape' })
    const firstEdit = rectangle({ id: 'shape', version: 2, x: 10 })
    const secondEdit = rectangle({ id: 'shape', version: 3, x: 20 })
    const sync = setup([original])

    sync.controller.onSceneChange([firstEdit])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)
    sync.controller.onSceneChange([secondEdit])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS - 1)

    expect(sync.sent).toEqual([[firstEdit]])
    vi.advanceTimersToNextTimer()
    expect(sync.sent).toEqual([[firstEdit], [secondEdit]])
  })

  it('does not send when the scene has not changed', () => {
    const element = rectangle({ id: 'shape' })
    const sync = setup([element])

    sync.controller.onSceneChange([element])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([])
  })

  it('sends a local deletion as a changed element', () => {
    const local = rectangle({ id: 'shape', version: 1 })
    const deletion = rectangle({ id: 'shape', version: 2, isDeleted: true })
    const sync = setup([local])

    sync.controller.onSceneChange([deletion])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([[deletion]])
  })

  it('detects a later version when Excalidraw mutates an element in place', () => {
    const drawing = rectangle({ id: 'shape' }) as Mutable<RectangleElement>
    const sync = setup([])

    sync.controller.onSceneChange([drawing])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)
    sync.sent.length = 0

    drawing.width = 100
    drawing.height = 100
    drawing.version = 2
    drawing.versionNonce = 2
    sync.controller.onSceneChange([drawing])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([[drawing]])
  })

  it('applies a winning remote update outside local undo history', () => {
    const local = rectangle({ id: 'shape', version: 1, x: 10 })
    const remote = rectangle({ id: 'shape', version: 2, x: 20 })
    const sync = setup([local])

    sync.receive([remote])

    expect(sync.updates).toEqual([
      {
        elements: [remote],
        captureUpdate: 'NEVER',
      },
    ])
    expect(sync.scene()).toEqual([remote])
  })

  it('preserves unrelated local elements when applying a remote fragment', () => {
    const local = rectangle({ id: 'shape', index: 'a', version: 1 })
    const untouched = rectangle({ id: 'untouched', index: 'b' })
    const remote = rectangle({ id: 'shape', index: 'a', version: 2 })
    const sync = setup([local, untouched])

    sync.receive([remote])

    expect(sync.scene()).toEqual([remote, untouched])
  })

  it('does not echo a remote update reported by Excalidraw', () => {
    const local = rectangle({ id: 'shape', version: 1 })
    const remote = rectangle({ id: 'shape', version: 2 })
    const sync = setup([local])

    sync.receive([remote])
    sync.controller.onSceneChange(sync.scene())
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([])
  })

  it('sends a later local edit to a remotely updated element', () => {
    const local = rectangle({ id: 'shape', version: 1 })
    const remote = rectangle({ id: 'shape', version: 2, x: 20 })
    const localEdit = rectangle({ id: 'shape', version: 3, x: 30 })
    const sync = setup([local])

    sync.receive([remote])
    sync.controller.onSceneChange(sync.scene())
    sync.controller.onSceneChange([localEdit])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([[localEdit]])
  })

  it('ignores a losing remote update', () => {
    const local = rectangle({ id: 'shape', version: 3, x: 30 })
    const remote = rectangle({ id: 'shape', version: 2, x: 20 })
    const sync = setup([local])

    sync.receive([remote])

    expect(sync.updates).toEqual([])
    expect(sync.scene()).toEqual([local])
  })

  it('applies and suppresses a remote deletion', () => {
    const local = rectangle({ id: 'shape', version: 1 })
    const deletion = rectangle({ id: 'shape', version: 2, isDeleted: true })
    const sync = setup([local])

    sync.receive([deletion])
    sync.controller.onSceneChange(sync.scene())
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.scene()).toEqual([deletion])
    expect(sync.sent).toEqual([])
  })

  it('ignores room data and cancels pending sends when disposed', () => {
    const local = rectangle({ id: 'shape', version: 1 })
    const localEdit = rectangle({ id: 'shape', version: 2 })
    const remote = rectangle({ id: 'remote', version: 1 })
    const sync = setup([local])

    sync.controller.onSceneChange([localEdit])
    sync.controller.dispose()
    sync.receive([remote])
    sync.receiveSnapshot([remote])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([])
    expect(sync.updates).toEqual([])
  })
})

describe('applySnapshot', () => {
  it('puts the room board on an empty board outside undo history', () => {
    const a = rectangle({ id: 'a', index: 'a' })
    const b = rectangle({ id: 'b', index: 'b' })
    const sync = setup([])

    sync.receiveSnapshot([a, b])

    expect(sync.updates).toEqual([{ elements: [a, b], captureUpdate: 'NEVER' }])
  })

  it('sends nothing back after applying it', () => {
    const a = rectangle({ id: 'a' })
    const sync = setup([])

    sync.receiveSnapshot([a])
    sync.controller.onSceneChange(sync.scene())
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([])
  })

  it('merges into the local board instead of replacing it', () => {
    const localOnly = rectangle({ id: 'local', index: 'a' })
    const older = rectangle({ id: 'shared', index: 'b', version: 1 })
    const newer = rectangle({ id: 'shared', index: 'b', version: 2, x: 9 })
    const sync = setup([localOnly, older])

    sync.receiveSnapshot([newer])

    expect(sync.scene()).toEqual([localOnly, newer])
  })

  it('applies an empty snapshot without changing the board', () => {
    const sync = setup([])

    sync.receiveSnapshot([])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.updates).toEqual([])
    expect(sync.sent).toEqual([])
  })

  it('resends a local edit that the room missed during a drop', () => {
    const roomCopy = rectangle({ id: 'shape', version: 1 })
    // On the local board, but its batch went out while the socket was down,
    // and send() drops messages then.
    const lostEdit = rectangle({ id: 'shape', version: 2, x: 40 })
    const sync = setup([lostEdit])

    sync.receiveSnapshot([roomCopy])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([[lostEdit]])
    expect(sync.scene()).toEqual([lostEdit])
  })

  it('resends a shape the room has never seen', () => {
    const roomShape = rectangle({ id: 'room', index: 'a' })
    const newShape = rectangle({ id: 'new', index: 'b' })
    const sync = setup([newShape])

    sync.receiveSnapshot([roomShape])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([[newShape]])
    expect(sync.scene()).toEqual([roomShape, newShape])
  })

  it('does not bring back a shape the room deleted', () => {
    const local = rectangle({ id: 'shape', version: 2, x: 5 })
    const roomDeletion = rectangle({ id: 'shape', version: 3, isDeleted: true })
    const sync = setup([local])

    sync.receiveSnapshot([roomDeletion])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.scene()).toEqual([roomDeletion])
    expect(sync.sent).toEqual([])
  })

  it('keeps a local deletion that beats the room and sends it', () => {
    const roomCopy = rectangle({ id: 'shape', version: 2 })
    const localDeletion = rectangle({
      id: 'shape',
      version: 3,
      isDeleted: true,
    })
    const sync = setup([localDeletion])

    sync.receiveSnapshot([roomCopy])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.scene()).toEqual([localDeletion])
    expect(sync.sent).toEqual([[localDeletion]])
  })

  it('does not send a shape created and deleted while the room never saw it', () => {
    const neverShared = rectangle({ id: 'temp', version: 2, isDeleted: true })
    const sync = setup([neverShared])

    sync.receiveSnapshot([])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([])
  })

  it('sends only the local winners, not the whole stale board', () => {
    const same = rectangle({ id: 'same', index: 'a' })
    const edited = rectangle({ id: 'edited', index: 'b', version: 2 })
    const roomEdited = rectangle({ id: 'edited', index: 'b', version: 1 })
    const sync = setup([same, edited])

    sync.receiveSnapshot([same, roomEdited])
    vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)

    expect(sync.sent).toEqual([[edited]])
  })
})

describe('whenEditorLoaded', () => {
  type ChangeListener = Parameters<EditorLoadApi['onChange']>[0]

  const editor = (isLoading: boolean) => {
    const listeners = new Set<ChangeListener>()
    const state = { isLoading }
    const api = {
      getAppState: () => state,
      onChange: (listener: ChangeListener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    } as unknown as EditorLoadApi
    return {
      api,
      listeners,
      emit(nextLoading: boolean) {
        state.isLoading = nextLoading
        for (const listener of [...listeners]) {
          listener([], state as never, {})
        }
      },
    }
  }

  it('runs straight away when Excalidraw has already loaded', () => {
    const callback = vi.fn()

    whenEditorLoaded(editor(false).api, callback)

    expect(callback).toHaveBeenCalledOnce()
  })

  it('waits for the first change after loading finishes, then stops listening', () => {
    const fake = editor(true)
    const callback = vi.fn()

    whenEditorLoaded(fake.api, callback)
    expect(callback).not.toHaveBeenCalled()

    fake.emit(true)
    expect(callback).not.toHaveBeenCalled()

    fake.emit(false)
    fake.emit(false)
    expect(callback).toHaveBeenCalledOnce()
    expect(fake.listeners.size).toBe(0)
  })

  it('never runs once cancelled', () => {
    const fake = editor(true)
    const callback = vi.fn()

    whenEditorLoaded(fake.api, callback)()
    fake.emit(false)

    expect(callback).not.toHaveBeenCalled()
    expect(fake.listeners.size).toBe(0)
  })
})
