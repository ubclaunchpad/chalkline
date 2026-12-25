// @vitest-environment jsdom
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmptyBoardHint } from './EmptyBoardHint'
import type { SceneContentApi } from './useBoardHasContent'

afterEach(cleanup)

const element = (isDeleted: boolean) =>
  ({ id: 'a', isDeleted }) as unknown as OrderedExcalidrawElement

const fakeApi = (initial: OrderedExcalidrawElement[] = []) => {
  let elements = initial
  const listeners = new Set<() => void>()
  return {
    api: {
      getSceneElementsIncludingDeleted: () => elements,
      onChange: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    } as unknown as SceneContentApi,
    setScene(next: OrderedExcalidrawElement[]) {
      elements = next
      act(() => {
        listeners.forEach((listener) => {
          listener()
        })
      })
    },
  }
}

const HINT = 'start by dragging a component onto the board'

describe('EmptyBoardHint', () => {
  it('shows the handwritten hint and button on an empty board', () => {
    render(<EmptyBoardHint api={fakeApi().api} onAddComponent={vi.fn()} />)

    expect(screen.getByText(HINT).className).toContain('font-handwriting')
    expect(screen.getByRole('button', { name: 'Add component' })).toBeDefined()
  })

  it('counts a board with only deleted shapes as empty', () => {
    render(
      <EmptyBoardHint
        api={fakeApi([element(true)]).api}
        onAddComponent={vi.fn()}
      />,
    )

    expect(screen.queryByText(HINT)).not.toBeNull()
  })

  it('hides when the board has a shape', () => {
    render(
      <EmptyBoardHint
        api={fakeApi([element(false)]).api}
        onAddComponent={vi.fn()}
      />,
    )

    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('hides as soon as a shape is added and returns when it is deleted', () => {
    const scene = fakeApi()
    render(<EmptyBoardHint api={scene.api} onAddComponent={vi.fn()} />)

    scene.setScene([element(false)])
    expect(screen.queryByText(HINT)).toBeNull()

    scene.setScene([element(true)])
    expect(screen.queryByText(HINT)).not.toBeNull()
  })

  it('does not flash before the editor loads', () => {
    render(<EmptyBoardHint api={null} onAddComponent={vi.fn()} />)

    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('lets pointer events through to the canvas except on the button', () => {
    render(<EmptyBoardHint api={fakeApi().api} onAddComponent={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Add component' })

    expect(button.closest('.pointer-events-none')).not.toBeNull()
    expect(button.className).toContain('pointer-events-auto')
  })

  it('draws a decorative arrow towards the toolbar', () => {
    const { container } = render(
      <EmptyBoardHint api={fakeApi().api} onAddComponent={vi.fn()} />,
    )
    const arrow = container.querySelector('[data-empty-board-arrow]')

    expect(arrow?.getAttribute('aria-hidden')).toBe('true')
    // Hidden by CSS once the toolbar leaves the left edge (boardCanvas.css).
    expect(arrow?.classList.contains('empty-board-arrow')).toBe(true)
  })

  it('calls onAddComponent from the button', () => {
    const onAddComponent = vi.fn()
    render(
      <EmptyBoardHint api={fakeApi().api} onAddComponent={onAddComponent} />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Add component' }))

    expect(onAddComponent).toHaveBeenCalledTimes(1)
  })
})
