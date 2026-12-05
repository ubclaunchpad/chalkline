// @vitest-environment jsdom
import { convertToExcalidrawElements } from '@excalidraw/excalidraw'
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentData } from '../catalog/catalog.ts'
import { changedElements } from '../realtime/sceneSync.ts'
import { useComponentPanel, type PanelApi } from './useComponentPanel.ts'

// Excalidraw needs a canvas, so fake it. Rename tests set the "measuring".
vi.mock('@excalidraw/excalidraw', () => ({
  newElementWith: vi.fn(
    (element: OrderedExcalidrawElement, updates: object) => ({
      ...element,
      ...updates,
      version: element.version + 1,
    }),
  ),
  convertToExcalidrawElements: vi.fn(),
}))

type RectangleElement = Extract<OrderedExcalidrawElement, { type: 'rectangle' }>
type TextElement = Extract<OrderedExcalidrawElement, { type: 'text' }>

const database: ComponentData = {
  v: 1,
  kind: 'database',
  name: 'Users DB',
  props: { engine: 'PostgreSQL', replicas: 1 },
}

const cache: ComponentData = {
  v: 1,
  kind: 'cache',
  name: 'Session cache',
  props: { engine: 'Redis', strategy: 'Cache-aside', ttlSeconds: 300 },
}

const base = {
  y: 0,
  width: 180,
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
  versionNonce: 1,
  isDeleted: false,
  groupIds: [],
  frameId: null,
  updated: 1,
  link: null,
  locked: false,
} as const

const box = ({
  id,
  customData,
  x = 0,
  version = 1,
  versionNonce = 1,
  labelId = null,
}: {
  id: string
  customData?: Record<string, unknown>
  x?: number
  version?: number
  versionNonce?: number
  labelId?: string | null
}): RectangleElement => ({
  ...base,
  id,
  type: 'rectangle',
  x,
  version,
  versionNonce,
  index: `a-${id}` as RectangleElement['index'],
  boundElements: labelId ? [{ id: labelId, type: 'text' }] : null,
  customData,
})

const label = ({
  id,
  containerId,
  text,
}: {
  id: string
  containerId: string
  text: string
}): TextElement => ({
  ...base,
  id,
  type: 'text',
  x: 0,
  version: 1,
  index: `b-${id}` as TextElement['index'],
  boundElements: null,
  fontSize: 20,
  fontFamily: 5,
  text,
  originalText: text,
  textAlign: 'center',
  verticalAlign: 'middle',
  containerId,
  autoResize: true,
  lineHeight: 1.25 as TextElement['lineHeight'],
})

// A database box with its label, a cache, and a plain rectangle.
const dbBox = box({ id: 'db', customData: database, labelId: 'db-label' })
const dbLabel = label({
  id: 'db-label',
  containerId: 'db',
  text: 'Users DB\ndatabase',
})
const cacheBox = box({ id: 'cache', customData: cache })
const plainBox = box({ id: 'plain' })
const board = [dbBox, dbLabel, cacheBox, plainBox]

// A fake Excalidraw API holding a scene that updateScene replaces.
function fakeApi(initial: readonly OrderedExcalidrawElement[]) {
  let scene = initial
  const updateScene = vi.fn(
    ({ elements }: { elements: readonly OrderedExcalidrawElement[] }) => {
      scene = elements
    },
  )
  const api = {
    getSceneElementsIncludingDeleted: () => scene,
    updateScene,
  } as unknown as PanelApi

  return {
    api,
    updateScene,
    setScene(elements: readonly OrderedExcalidrawElement[]) {
      scene = elements
    },
    // The elements passed to the first updateScene call.
    savedScene(): readonly OrderedExcalidrawElement[] {
      return updateScene.mock.calls[0][0].elements
    },
  }
}

// Renders the hook and selects the given element ids on the given scene.
function renderPanel(
  fake: ReturnType<typeof fakeApi>,
  selected: string[],
  elements: readonly OrderedExcalidrawElement[] = board,
) {
  const hook = renderHook(() => useComponentPanel(fake.api))
  select(hook, selected, elements)
  return hook
}

function select(
  hook: { result: { current: ReturnType<typeof useComponentPanel> } },
  ids: string[],
  elements: readonly OrderedExcalidrawElement[] = board,
) {
  act(() => {
    hook.result.current.onSceneChange(elements, {
      selectedElementIds: Object.fromEntries(
        ids.map((id) => [id, true] as const),
      ),
    })
  })
}

beforeEach(() => {
  vi.mocked(convertToExcalidrawElements).mockReset()
})

afterEach(() => {
  cleanup()
})

describe('useComponentPanel selection', () => {
  it('selects a single component with its data', () => {
    const { result } = renderPanel(fakeApi(board), ['db'])

    expect(result.current.selection).toMatchObject({
      elementKey: 'db-1-1',
      data: database,
    })
  })

  it.each([
    ['nothing', []],
    ['a plain shape', ['plain']],
    ['several components', ['db', 'cache']],
  ])('hides the panel when %s is selected', (_, ids) => {
    const { result } = renderPanel(fakeApi(board), ids)

    expect(result.current.selection).toBeNull()
  })

  it('keeps the same selection object when nothing relevant changed', () => {
    const hook = renderPanel(fakeApi(board), ['db'])
    const first = hook.result.current.selection

    // e.g. a pointer move: Excalidraw calls onChange, but the box is the same.
    select(hook, ['db'])

    expect(hook.result.current.selection).toBe(first)
  })

  it('refreshes when the selected component gets a new version', () => {
    const hook = renderPanel(fakeApi(board), ['db'])
    const first = hook.result.current.selection

    // e.g. someone else edited it and the change synced in.
    const edited = box({
      id: 'db',
      customData: { ...database, props: { engine: 'MySQL', replicas: 1 } },
      labelId: 'db-label',
      version: 2,
    })
    select(hook, ['db'], [edited, dbLabel, cacheBox, plainBox])

    expect(hook.result.current.selection).not.toBe(first)
    expect(hook.result.current.selection).toMatchObject({
      elementKey: 'db-2-1',
      data: { props: { engine: 'MySQL' } },
    })
  })

  it('refreshes when a tied save loses to the same version', () => {
    // Both users saved version 1 → 2; the lower versionNonce wins.
    const withReplicas = (replicas: number, versionNonce: number) =>
      box({
        id: 'db',
        customData: { ...database, props: { ...database.props, replicas } },
        labelId: 'db-label',
        version: 2,
        versionNonce,
      })
    const hook = renderPanel(fakeApi(board), ['db'])

    select(hook, ['db'], [withReplicas(3, 50), dbLabel, cacheBox, plainBox])
    select(hook, ['db'], [withReplicas(4, 20), dbLabel, cacheBox, plainBox])

    expect(hook.result.current.selection?.data.props).toMatchObject({
      replicas: 4,
    })
  })
})

describe('useComponentPanel save', () => {
  it('saves nothing while the board is catching up', () => {
    const fake = fakeApi(board)
    const hook = renderHook(() => useComponentPanel(fake.api, false))
    select(hook, ['db'])

    act(() => {
      hook.result.current.save({ props: { engine: 'MySQL' } })
    })

    expect(fake.updateScene).not.toHaveBeenCalled()
    expect(hook.result.current.errors).toEqual({})
  })

  it('saves a valid change so scene sync sends only that box', () => {
    const fake = fakeApi(board)
    const { result } = renderPanel(fake, ['db'])

    act(() => {
      result.current.save({ props: { engine: 'MySQL' } })
    })

    expect(fake.updateScene).toHaveBeenCalledTimes(1)
    const saved = fake.savedScene()
    expect(changedElements(board, saved).map((el) => el.id)).toEqual(['db'])
    expect(saved[0].customData).toEqual({
      ...database,
      props: { engine: 'MySQL', replicas: 1 },
    })
  })

  it('shows errors for an invalid change and saves nothing', () => {
    const fake = fakeApi(board)
    const { result } = renderPanel(fake, ['db'])

    act(() => {
      result.current.save({ props: { replicas: 0 } })
    })

    expect(result.current.errors).toEqual({
      replicas: 'must be at least 1',
    })
    expect(fake.updateScene).not.toHaveBeenCalled()
  })

  it('clears errors when the saved value is committed again, saving nothing', () => {
    const fake = fakeApi(board)
    const { result } = renderPanel(fake, ['db'])

    act(() => {
      result.current.save({ props: { replicas: 0 } })
    })
    act(() => {
      result.current.save({ props: { replicas: 1 } })
    })

    expect(result.current.errors).toEqual({})
    expect(fake.updateScene).not.toHaveBeenCalled()
  })

  it("does not show one component's errors on another", () => {
    const hook = renderPanel(fakeApi(board), ['db'])

    act(() => {
      hook.result.current.save({ props: { replicas: 0 } })
    })
    select(hook, ['cache'])

    expect(hook.result.current.errors).toEqual({})
  })

  it('does not bring old errors back when a component is selected again', () => {
    const hook = renderPanel(fakeApi(board), ['db'])

    act(() => {
      hook.result.current.save({ props: { replicas: 0 } })
    })
    select(hook, ['cache'])
    select(hook, ['db'])

    expect(hook.result.current.errors).toEqual({})
  })

  it('clears errors after a valid save', () => {
    const { result } = renderPanel(fakeApi(board), ['db'])

    act(() => {
      result.current.save({ props: { replicas: 0 } })
    })
    act(() => {
      result.current.save({ props: { replicas: 2 } })
    })

    expect(result.current.errors).toEqual({})
  })

  it("keeps a field's error when a different field saves", () => {
    const { result } = renderPanel(fakeApi(board), ['db'])

    act(() => {
      result.current.save({ props: { replicas: 0 } })
    })
    act(() => {
      result.current.save({ props: { engine: 'MySQL' } })
    })

    expect(result.current.errors).toEqual({ replicas: 'must be at least 1' })
  })

  it("keeps a field's error when a different field fails", () => {
    const { result } = renderPanel(fakeApi(board), ['db'])

    act(() => {
      result.current.save({ props: { replicas: 0 } })
    })
    act(() => {
      result.current.save({ name: '' })
    })

    expect(result.current.errors).toEqual({
      replicas: 'must be at least 1',
      name: 'is required',
    })
  })

  it('clears a name error once the name saves, keeping other errors', () => {
    const { result } = renderPanel(fakeApi(board), ['db'])

    act(() => {
      result.current.save({ props: { replicas: 0 } })
    })
    act(() => {
      result.current.save({ name: '' })
    })
    act(() => {
      result.current.save({ name: database.name })
    })

    expect(result.current.errors).toEqual({ replicas: 'must be at least 1' })
  })

  it('drops an error once someone else changes that field', () => {
    const fake = fakeApi(board)
    const hook = renderPanel(fake, ['db'])

    act(() => {
      hook.result.current.save({ props: { replicas: 0 } })
    })
    act(() => {
      hook.result.current.save({ name: '' })
    })

    // A collaborator sets replicas to 4.
    const edited = box({
      id: 'db',
      customData: { ...database, props: { engine: 'PostgreSQL', replicas: 4 } },
      labelId: 'db-label',
      version: 2,
    })
    const remote = [edited, dbLabel, cacheBox, plainBox]
    fake.setScene(remote)
    select(hook, ['db'], remote)

    expect(hook.result.current.errors).toEqual({ name: 'is required' })
  })

  it('keeps an error when someone else changes a different field', () => {
    const fake = fakeApi(board)
    const hook = renderPanel(fake, ['db'])

    act(() => {
      hook.result.current.save({ props: { replicas: 0 } })
    })

    const edited = box({
      id: 'db',
      customData: { ...database, props: { engine: 'MySQL', replicas: 1 } },
      labelId: 'db-label',
      version: 2,
    })
    const remote = [edited, dbLabel, cacheBox, plainBox]
    fake.setScene(remote)
    select(hook, ['db'], remote)

    expect(hook.result.current.errors).toEqual({
      replicas: 'must be at least 1',
    })
  })

  it('does not bring an error back when the value later returns', () => {
    const fake = fakeApi(board)
    const hook = renderPanel(fake, ['db'])

    act(() => {
      hook.result.current.save({ props: { replicas: 0 } })
    })

    // A collaborator sets replicas to 4, then back to 1.
    const remoteReplicas = (replicas: number, version: number) => {
      const edited = box({
        id: 'db',
        customData: { ...database, props: { engine: 'PostgreSQL', replicas } },
        labelId: 'db-label',
        version,
      })
      const scene = [edited, dbLabel, cacheBox, plainBox]
      fake.setScene(scene)
      select(hook, ['db'], scene)
    }
    remoteReplicas(4, 2)
    remoteReplicas(1, 3)

    expect(hook.result.current.errors).toEqual({})
  })

  it('drops a name error once someone else renames the component', () => {
    const fake = fakeApi(board)
    const hook = renderPanel(fake, ['db'])

    act(() => {
      hook.result.current.save({ name: '' })
    })
    expect(hook.result.current.errors).toEqual({ name: 'is required' })

    const renamed = box({
      id: 'db',
      customData: { ...database, name: 'Orders DB' },
      labelId: 'db-label',
      version: 2,
    })
    const scene = [renamed, dbLabel, cacheBox, plainBox]
    fake.setScene(scene)
    select(hook, ['db'], scene)

    expect(hook.result.current.errors).toEqual({})
  })

  it('does not update the scene when nothing changed', () => {
    const fake = fakeApi(board)
    const { result } = renderPanel(fake, ['db'])

    act(() => {
      result.current.save({ props: { engine: 'PostgreSQL' } })
    })

    expect(fake.updateScene).not.toHaveBeenCalled()
  })

  it('renames the box and its label in one update', () => {
    vi.mocked(convertToExcalidrawElements).mockReturnValue([
      box({ id: 'throwaway-box' }),
      label({
        id: 'throwaway-label',
        containerId: 'throwaway-box',
        text: 'Orders DB\ndatabase',
      }),
    ])
    const fake = fakeApi(board)
    const { result } = renderPanel(fake, ['db'])

    act(() => {
      result.current.save({ name: 'Orders DB' })
    })

    expect(fake.updateScene).toHaveBeenCalledTimes(1)
    const saved = fake.savedScene()
    // Both the box and its label are sent, and nothing else.
    expect(changedElements(board, saved).map((el) => el.id)).toEqual([
      'db',
      'db-label',
    ])
    expect(saved[1]).toMatchObject({
      id: 'db-label',
      text: 'Orders DB\ndatabase',
    })
  })

  it('keeps a move that synced in after the box was selected', () => {
    const fake = fakeApi(board)
    const { result } = renderPanel(fake, ['db'])

    // Someone else moves the box; the panel's selection still has the old copy.
    const moved = box({
      id: 'db',
      customData: database,
      labelId: 'db-label',
      x: 500,
      version: 2,
    })
    fake.setScene([moved, dbLabel, cacheBox, plainBox])

    act(() => {
      result.current.save({ props: { engine: 'MySQL' } })
    })

    expect(fake.savedScene()[0]).toMatchObject({ id: 'db', x: 500 })
  })
})

describe('useComponentPanel with component cards', () => {
  // A card: the component's box plus its locked name and detail lines, all
  // in the card's own group (see cards/cardParts.ts).
  const cardPart = (
    id: string,
    part: 'name' | 'detail',
    text: string,
  ): TextElement => ({
    ...label({ id, containerId: '', text }),
    containerId: null,
    groupIds: ['card-1'],
    locked: true,
    customData: { v: 1, annotation: 'card', part },
  })
  const cardBox: RectangleElement = {
    ...box({ id: 'card', customData: database }),
    groupIds: ['card-1'],
  }
  const cardName = cardPart('card-name', 'name', 'Users DB')
  const cardDetail = cardPart('card-detail', 'detail', 'PostgreSQL')
  const cardBoard = [cardBox, cardName, cardDetail, plainBox]

  it('selects a card clicked as a whole group', () => {
    const fake = fakeApi(cardBoard)
    const { result } = renderPanel(
      fake,
      ['card', 'card-name', 'card-detail'],
      cardBoard,
    )

    expect(result.current.selection?.element.id).toBe('card')
  })

  it('updates the card text in the same update as the component', () => {
    const fake = fakeApi(cardBoard)
    const { result } = renderPanel(fake, ['card'], cardBoard)

    act(() => {
      result.current.save({ name: 'Orders DB' })
    })

    expect(fake.updateScene).toHaveBeenCalledTimes(1)
    const saved = fake.savedScene()
    expect(changedElements(cardBoard, saved).map((el) => el.id)).toEqual([
      'card',
      'card-name',
    ])
    expect(saved[1]).toMatchObject({ id: 'card-name', text: 'Orders DB' })
    // A card has no Excalidraw label, so nothing is measured or resized.
    expect(convertToExcalidrawElements).not.toHaveBeenCalled()
  })
})
