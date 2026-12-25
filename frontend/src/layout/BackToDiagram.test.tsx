// @vitest-environment jsdom
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BackToDiagram } from './BackToDiagram'

interface Box {
  id: string
  x: number
  y: number
}

// Use rectangles in place of Excalidraw's canvas renderer.
vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { NEVER: 'NEVER' },
  getVisibleSceneBounds: ({
    scrollX,
    scrollY,
    width,
    height,
    zoom,
  }: AppState) => [
    -scrollX,
    -scrollY,
    width / zoom.value - scrollX,
    height / zoom.value - scrollY,
  ],
  getCommonBounds: ([box]: Box[]) => [box.x, box.y, box.x + 50, box.y + 50],
}))

const shape = { id: 'a', x: 0, y: 0 }
const back = () => screen.queryByRole('button', { name: 'Back to diagram' })

function board(elements: Box[] = [shape]) {
  const state = {
    width: 800,
    height: 400,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 1 },
  }
  let check: () => void
  const api = {
    getSceneElements: () => elements,
    getAppState: () => state,
    onChange(listener: () => void) {
      check = listener
      return vi.fn()
    },
    updateScene: vi.fn(),
    scrollToContent: vi.fn(),
  }
  render(
    <div>
      <div className="excalidraw-container" tabIndex={0} />
      <BackToDiagram api={api as unknown as ExcalidrawImperativeAPI} />
    </div>,
  )
  return {
    api,
    move: (change: Partial<typeof state>, scene = elements) => {
      Object.assign(state, change)
      elements = scene
      act(() => {
        check()
      })
    },
  }
}

afterEach(cleanup)

describe('Back to diagram', () => {
  it('waits a viewport beyond the nearest live shape and stays until one is visible', () => {
    const { move } = board([])
    move({ scrollX: -2000 })
    expect(back()).toBeNull()
    move({ scrollX: -750 }, [shape])
    expect(back()).toBeNull()
    move({ zoom: { value: 2 } })
    expect(back()).not.toBeNull()
    move({ scrollX: -100 })
    expect(back()).not.toBeNull()
    move({ scrollX: -45 })
    expect(back()).toBeNull()
    move({ scrollY: -400 })
    expect(back()).not.toBeNull()
    move({}, [])
    expect(back()).toBeNull()
  })

  it('can detect the empty space between two distant groups', () => {
    board([
      { ...shape, x: -3000 },
      { id: 'b', x: 3000, y: 0 },
    ])
    expect(back()).not.toBeNull()
  })

  it('dismisses locally and only offers help again after seeing content', () => {
    const { api, move } = board()
    move({ scrollX: -3000 })
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(back()).toBeNull()
    move({ scrollX: -300 })
    move({ scrollX: -2800 })
    expect(back()).toBeNull()
    expect(api.updateScene).not.toHaveBeenCalled()
    expect(api.scrollToContent).not.toHaveBeenCalled()
    move({ scrollX: 0 })
    move({ scrollX: -2800 })
    expect(back()).not.toBeNull()
  })

  it('restores only the last visible view, including its zoom, and hands focus back', () => {
    const { api, move } = board()
    const view = { scrollX: 20, scrollY: 30, zoom: { value: 2 } }
    move(view)
    // Just touching the edge leaves no part of the shape on screen.
    move({ scrollX: -50 })
    move({ scrollX: -2000, zoom: { value: 1 } })
    fireEvent.click(screen.getByRole('button', { name: 'Back to diagram' }))
    expect(api.updateScene.mock.calls).toEqual([
      [{ appState: view, captureUpdate: 'NEVER' }],
    ])
    expect(api.scrollToContent).not.toHaveBeenCalled()
    expect(document.activeElement?.className).toBe('excalidraw-container')
    expect(back()).toBeNull()
  })

  it('recentres without animation if a collaborator moved the content away', () => {
    const { api, move } = board()
    move({ scrollY: -3000 })
    move({}, [{ ...shape, x: 4000 }])
    fireEvent.click(screen.getByRole('button', { name: 'Back to diagram' }))
    expect(api.scrollToContent).toHaveBeenCalledWith(undefined, {
      animate: false,
    })
    expect(api.updateScene).not.toHaveBeenCalled()
    expect(back()).toBeNull()
  })
})
