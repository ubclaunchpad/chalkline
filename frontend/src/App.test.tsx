// @vitest-environment jsdom
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from '@excalidraw/excalidraw/types'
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
  initialData?: ExcalidrawProps['initialData']
  viewModeEnabled?: boolean
  generateLinkForSelection?: ExcalidrawProps['generateLinkForSelection']
  onLinkOpen?: ExcalidrawProps['onLinkOpen']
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

  const scrollToContent = vi.fn()

  return {
    scrollToContent,
    api: {
      scrollToContent,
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
      scrollToContent.mockClear()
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
function serverJoins(
  elements: readonly OrderedExcalidrawElement[] = [],
  access: 'edit' | 'view' = 'edit',
) {
  socket().serverOpens()
  socket().serverSends({ type: 'welcome', clientId: 'c_me', access })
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
    expect(screen.getByAltText('Chalkline')).toBeDefined()
    expect(screen.getByText('team')).toBeDefined()
    expect(screen.getByRole('status').textContent).toBe('Connecting…')
    // Disabled until the server says what this page may do.
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /share/i })
        .disabled,
    ).toBe(true)
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /theme/i })).toBeNull()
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

  it('returns focus to the component-panel button when the panel closes', () => {
    render(<App />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Close components panel' }),
    )

    const opener = screen.getByRole('button', {
      name: 'Show components panel',
    })
    expect(document.activeElement).toBe(opener)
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
      expect.stringContaining('"type":"hello"'),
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
      socket().serverSends({
        type: 'welcome',
        clientId: 'c_me',
        access: 'edit',
      })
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

describe('App access', () => {
  const addButtons = () =>
    screen.getAllByRole<HTMLButtonElement>('button', { name: /^Add / })

  it('shows a viewer live edits with every editing tool disabled', () => {
    render(<App />)
    const live = rectangle({ id: 'live' })

    act(() => {
      serverJoins([], 'view')
      socket().serverSends({ type: 'change', from: 'c_2', elements: [live] })
    })

    expect(screen.getByText('View only')).toBeDefined()
    expect(screen.getByRole('status').textContent).toBe('Connected')
    expect(mockExcalidraw.props?.viewModeEnabled).toBe(true)
    expect(addButtons().every((button) => button.disabled)).toBe(true)
    expect(mockExcalidraw.updateScene).toHaveBeenCalledWith({
      elements: [live],
      captureUpdate: 'NEVER',
    })
  })

  it('never sends a change from a viewer', () => {
    render(<App />)
    const local = rectangle({ id: 'local' })

    act(() => {
      serverJoins([], 'view')
      mockExcalidraw.props?.onChange?.([local], { selectedElementIds: {} })
      vi.advanceTimersByTime(SCENE_SEND_INTERVAL_MS)
    })

    expect(socket().sent).toHaveLength(1) // Only hello.
  })

  it('shows editors no badge', () => {
    render(<App />)
    act(() => {
      serverJoins()
    })
    expect(screen.queryByText('View only')).toBeNull()
  })

  it('explains a refused link, without asking for a name', () => {
    localStorage.removeItem('chalkline.displayName')
    HTMLDialogElement.prototype.showModal = () => undefined
    HTMLDialogElement.prototype.close = () => undefined
    render(<App />)
    expect(screen.getByLabelText('Display name')).toBeDefined()

    act(() => {
      socket().serverOpens()
      socket().serverRefuses()
    })

    expect(screen.getByRole('alert').textContent).toContain(
      "This link doesn't open this board",
    )
    expect(screen.queryByLabelText('Display name')).toBeNull()
    expect(mockExcalidraw.props?.viewModeEnabled).toBe(true)
  })

  it('scrolls to objects on this board and leaves other links alone', () => {
    render(<App />)
    const open = (link: string) => {
      const event = new CustomEvent('excalidraw-link', { cancelable: true })
      mockExcalidraw.props?.onLinkOpen?.(
        { ...rectangle({ id: 'a' }), link, isDeleted: false },
        event as unknown as Parameters<
          NonNullable<ExcalidrawProps['onLinkOpen']>
        >[1],
      )
      return event.defaultPrevented
    }
    const link = mockExcalidraw.props?.generateLinkForSelection?.(
      'a',
      'element',
    )
    if (!link) throw new Error('no object link was built')

    expect(open(link)).toBe(true)
    expect(mockExcalidraw.scrollToContent).toHaveBeenCalledWith(link, {
      animate: true,
    })
    expect(open('https://example.com/')).toBe(false)
    expect(mockExcalidraw.scrollToContent).toHaveBeenCalledOnce()
  })
})
