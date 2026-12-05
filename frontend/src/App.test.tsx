// @vitest-environment jsdom
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { FakeWebSocket } from './realtime/fakeWebSocket'
import { SCENE_SEND_INTERVAL_MS } from './realtime/useSceneSync'

interface MockExcalidrawProps {
  excalidrawAPI?: (api: ExcalidrawImperativeAPI) => void
  onChange?: (
    elements: readonly OrderedExcalidrawElement[],
    appState: { selectedElementIds: Readonly<Record<string, true>> },
  ) => void
  theme?: 'dark' | 'light'
  gridModeEnabled?: boolean
  onScrollChange?: (
    scrollX: number,
    scrollY: number,
    zoom: { value: number },
  ) => void
  initialData?: {
    appState?: {
      viewBackgroundColor?: string
      zoom?: { value: number }
      exportBackground?: boolean
      gridSize?: number
      gridStep?: number
    }
  }
  viewModeEnabled?: boolean
}

const mockExcalidraw = vi.hoisted(() => {
  let scene: readonly OrderedExcalidrawElement[] = []
  const updateScene = vi.fn(
    ({ elements }: { elements?: readonly OrderedExcalidrawElement[] }) => {
      if (elements) scene = elements
    },
  )

  type ChangeListener = (
    elements: readonly OrderedExcalidrawElement[],
    appState: unknown,
  ) => void
  const changeListeners = new Set<ChangeListener>()
  const appState = {
    activeTool: { type: 'selection' },
    isLoading: false,
    viewBackgroundColor: 'transparent',
  }

  return {
    api: {
      addFiles: () => undefined,
      getAppState: () => appState,
      getSceneElementsIncludingDeleted: () => scene,
      onChange: (listener: ChangeListener) => {
        changeListeners.add(listener)
        return () => {
          changeListeners.delete(listener)
        }
      },
      onPointerUp: () => () => undefined,
      setActiveTool: () => undefined,
      updateScene,
    } as unknown as ExcalidrawImperativeAPI,
    updateScene,
    apiRegistrations: 0,
    props: null as MockExcalidrawProps | null,
    reset() {
      scene = []
      appState.isLoading = false
      changeListeners.clear()
      this.props = null
      this.apiRegistrations = 0
      updateScene.mockClear()
    },
    setScene(elements: readonly OrderedExcalidrawElement[]) {
      scene = elements
    },
    startLoading() {
      appState.isLoading = true
    },
    // Like Excalidraw: loading ends by replacing the scene with initialData's
    // elements (none), then reporting the change.
    finishLoading() {
      scene = []
      appState.isLoading = false
      for (const listener of [...changeListeners]) listener(scene, appState)
    },
  }
})

vi.mock('@excalidraw/excalidraw', async () => {
  const { useEffect } = await import('react')

  return {
    CaptureUpdateAction: {
      NEVER: 'NEVER',
    },
    Excalidraw(props: MockExcalidrawProps) {
      mockExcalidraw.props = props
      const { excalidrawAPI } = props
      useEffect(() => {
        mockExcalidraw.apiRegistrations += 1
        excalidrawAPI?.(mockExcalidraw.api)
      }, [excalidrawAPI])
      return null
    },
  }
})

type RectangleElement = Extract<OrderedExcalidrawElement, { type: 'rectangle' }>

const rectangle = ({
  id,
  version = 1,
  x = 0,
}: {
  id: string
  version?: number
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
  versionNonce: 1,
  index: id as RectangleElement['index'],
  isDeleted: false,
  groupIds: [],
  frameId: null,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
})

// What the server sends on every join: welcome, then the room's board.
function serverJoins(elements: readonly OrderedExcalidrawElement[] = []) {
  socket().serverOpens()
  socket().serverSends({ type: 'welcome', clientId: 'c_me' })
  socket().serverSends({ type: 'snapshot', elements })
}

function socket(): FakeWebSocket {
  const connection = FakeWebSocket.instances.at(0)
  if (!connection) throw new Error('no socket was opened')
  return connection
}

beforeEach(() => {
  FakeWebSocket.instances = []
  mockExcalidraw.reset()
  localStorage.setItem('chalkline.displayName', 'Test user')
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = () => undefined
      disconnect = () => undefined
    },
  )
  window.history.replaceState(null, '', '/?board=team')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('App scene synchronization', () => {
  it('loads the board in Chalkline dark mode with truthful product chrome', () => {
    render(<App />)

    expect(mockExcalidraw.props?.theme).toBe('dark')
    expect(screen.getByRole('img', { name: 'Chalkline' })).toBeDefined()
    expect(screen.getByText('team')).toBeDefined()
    expect(screen.getByRole('status').textContent).toBe('Connecting…')
    expect(screen.queryByRole('button', { name: /share/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /theme/i })).toBeNull()
  })

  it('shows the navy canvas through a snapping grid', () => {
    render(<App />)

    expect(mockExcalidraw.props?.gridModeEnabled).toBe(true)
    expect(mockExcalidraw.props?.initialData?.appState).toEqual({
      // Transparent, so the bg-canvas token shows instead of Excalidraw's
      // dark-mode inversion of a painted background.
      viewBackgroundColor: 'transparent',
      zoom: { value: 0.8 },
      exportBackground: false,
      gridSize: 20,
      gridStep: 1,
    })
  })

  it('starts the dot grid at the default zoom', () => {
    const { container } = render(<App />)
    const canvas = container.querySelector<HTMLElement>('.board-canvas')

    expect(canvas?.style.getPropertyValue('--board-grid-size')).toBe('16px')
  })

  it('moves the dot grid with the canvas when it pans and zooms', () => {
    const { container } = render(<App />)
    const canvas = container.querySelector<HTMLElement>('.board-canvas')
    expect(canvas).not.toBeNull()

    act(() => {
      mockExcalidraw.props?.onScrollChange?.(-35, 12, { value: 2 })
    })

    expect(canvas?.style.getPropertyValue('--board-grid-size')).toBe('40px')
    expect(canvas?.style.getPropertyValue('--board-grid-x')).toBe('10px')
    expect(canvas?.style.getPropertyValue('--board-grid-y')).toBe('24px')
  })

  it('shows the zoom level Excalidraw reports', () => {
    render(<App />)
    expect(screen.getByText('80%')).toBeDefined()

    act(() => {
      mockExcalidraw.props?.onScrollChange?.(0, 0, { value: 1.5 })
    })

    expect(screen.getByText('150%')).toBeDefined()
  })

  it('hides the empty-board hint until the board has caught up', () => {
    render(<App />)
    act(() => {
      socket().serverOpens()
      socket().serverSends({ type: 'welcome', clientId: 'c_me' })
    })
    expect(screen.queryByRole('button', { name: 'Add component' })).toBeNull()

    act(() => {
      socket().serverSends({ type: 'snapshot', elements: [] })
    })
    expect(screen.getByRole('button', { name: 'Add component' })).toBeDefined()
  })

  it('opens the components panel and focuses it from the empty board', () => {
    render(<App />)
    act(() => {
      serverJoins()
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Hide components panel' }),
    )
    const sidebar = document.getElementById('component-sidebar')
    expect(sidebar?.parentElement?.hidden).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Add component' }))

    expect(sidebar?.parentElement?.hidden).toBe(false)
    expect(document.activeElement).toBe(
      screen.getByRole('searchbox', { name: 'Search components' }),
    )
  })

  it('focuses the open components panel from the empty board', () => {
    render(<App />)
    act(() => {
      serverJoins()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Add component' }))

    expect(document.activeElement).toBe(
      screen.getByRole('searchbox', { name: 'Search components' }),
    )
  })

  it('starts with a transparent board canvas and a transparent image export', () => {
    render(<App />)

    expect(mockExcalidraw.props?.initialData).toMatchObject({
      appState: { viewBackgroundColor: 'transparent', exportBackground: false },
    })
  })

  it('keeps the same editor scene when the component panel is toggled', () => {
    render(<App />)
    const local = rectangle({ id: 'kept' })
    mockExcalidraw.setScene([local])

    fireEvent.click(
      screen.getByRole('button', { name: 'Hide components panel' }),
    )

    const sidebar = document.getElementById('component-sidebar')
    expect(sidebar?.parentElement?.hidden).toBe(true)
    expect(mockExcalidraw.api.getSceneElementsIncludingDeleted()).toEqual([
      local,
    ])
    expect(mockExcalidraw.apiRegistrations).toBe(1)

    fireEvent.click(
      screen.getByRole('button', { name: 'Show components panel' }),
    )
    expect(sidebar?.parentElement?.hidden).toBe(false)
    expect(mockExcalidraw.apiRegistrations).toBe(1)
  })

  it('dismisses the component panel with Escape and returns focus', () => {
    render(<App />)
    const sidebar = document.getElementById('component-sidebar')
    if (!sidebar) throw new Error('component sidebar was not rendered')

    screen.getByRole('button', { name: /Add Client:/ }).focus()
    fireEvent.keyDown(sidebar, { key: 'Escape' })

    const opener = screen.getByRole('button', {
      name: 'Show components panel',
    })
    expect(document.activeElement).toBe(opener)
    expect(sidebar.parentElement?.hidden).toBe(true)
  })

  it('sends local changes through the one shared board connection', () => {
    render(<App />)
    expect(FakeWebSocket.instances).toHaveLength(1)

    const local = rectangle({ id: 'local' })
    mockExcalidraw.setScene([local])

    act(() => {
      serverJoins()
      mockExcalidraw.props?.onChange?.([local], { selectedElementIds: {} })
      vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)
    })

    expect(socket().sent).toEqual([
      JSON.stringify({ type: 'change', elements: [local] }),
    ])
  })

  it('applies remote changes to the Excalidraw scene', () => {
    const local = rectangle({ id: 'shape', x: 10 })
    const remote = rectangle({ id: 'shape', version: 2, x: 20 })
    mockExcalidraw.setScene([local])
    render(<App />)

    act(() => {
      serverJoins([local])
      socket().serverSends({
        type: 'change',
        from: 'another-client',
        elements: [remote],
      })
    })

    expect(mockExcalidraw.updateScene).toHaveBeenCalledWith({
      elements: [remote],
      captureUpdate: 'NEVER',
    })
  })
})

describe('App catch-up', () => {
  it('shows the board a late joiner receives in the snapshot', () => {
    const existing = rectangle({ id: 'existing' })
    render(<App />)

    act(() => {
      serverJoins([existing])
    })

    expect(mockExcalidraw.updateScene).toHaveBeenCalledWith({
      elements: [existing],
      captureUpdate: 'NEVER',
    })
    expect(screen.getByRole('status').textContent).toBe('Connected')
  })

  it('is read-only until the snapshot is applied', () => {
    render(<App />)
    const addButtons = () =>
      screen.getAllByRole<HTMLButtonElement>('button', { name: /^Add / })

    act(() => {
      socket().serverOpens()
      socket().serverSends({ type: 'welcome', clientId: 'c_me' })
    })
    expect(mockExcalidraw.props?.viewModeEnabled).toBe(true)
    expect(addButtons().every((button) => button.disabled)).toBe(true)
    expect(screen.getByRole('status').textContent).toBe('Catching up…')

    act(() => {
      socket().serverSends({ type: 'snapshot', elements: [] })
    })
    expect(mockExcalidraw.props?.viewModeEnabled).toBe(false)
    expect(addButtons().every((button) => !button.disabled)).toBe(true)
  })

  it('does not add a component while catching up', () => {
    render(<App />)
    act(() => {
      socket().serverOpens()
    })

    fireEvent.click(screen.getAllByRole('button', { name: /^Add / })[0])

    expect(mockExcalidraw.updateScene).not.toHaveBeenCalled()
  })

  it('waits for Excalidraw to finish loading before applying the snapshot', () => {
    const existing = rectangle({ id: 'existing' })
    mockExcalidraw.startLoading()
    render(<App />)

    act(() => {
      serverJoins([existing])
    })
    expect(mockExcalidraw.updateScene).not.toHaveBeenCalled()
    expect(mockExcalidraw.props?.viewModeEnabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe('Catching up…')

    act(() => {
      mockExcalidraw.finishLoading()
    })
    expect(mockExcalidraw.api.getSceneElementsIncludingDeleted()).toEqual([
      existing,
    ])
    expect(mockExcalidraw.props?.viewModeEnabled).toBe(false)
    expect(screen.getByRole('status').textContent).toBe('Connected')
  })

  it('goes read-only again while reconnecting', () => {
    render(<App />)
    act(() => {
      serverJoins()
    })

    act(() => {
      socket().serverDrops()
    })

    expect(mockExcalidraw.props?.viewModeEnabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe('Reconnecting…')
  })
})
