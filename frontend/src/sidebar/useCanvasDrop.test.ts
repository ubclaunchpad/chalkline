// @vitest-environment jsdom
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { renderHook } from '@testing-library/react'
import type { DragEvent } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { COMPONENT_DRAG_MIME } from './catalog'
import { useCanvasDropHandlers } from './useCanvasDrop'

const addComponentAtViewportPoint = vi.hoisted(() => vi.fn())
vi.mock('./addComponent', () => ({ addComponentAtViewportPoint }))

const api = {} as ExcalidrawImperativeAPI

// A drag carrying the first catalog kind ('client').
const dragEvent = () => {
  const preventDefault = vi.fn()
  const stopPropagation = vi.fn()
  const event = {
    preventDefault,
    stopPropagation,
    clientX: 10,
    clientY: 20,
    dataTransfer: {
      types: [COMPONENT_DRAG_MIME],
      getData: () => 'client',
    },
  } as unknown as DragEvent
  return { event, preventDefault, stopPropagation }
}

beforeEach(() => {
  addComponentAtViewportPoint.mockClear()
})

describe('useCanvasDropHandlers', () => {
  it('adds a dropped component when the board is editable', () => {
    const { result } = renderHook(() => useCanvasDropHandlers(api, true))
    const over = dragEvent()
    const drop = dragEvent()

    result.current.onDragOver(over.event)
    result.current.onDrop(drop.event)

    expect(over.preventDefault).toHaveBeenCalled()
    expect(addComponentAtViewportPoint).toHaveBeenCalledTimes(1)
  })

  it('refuses drops while the board is catching up', () => {
    const { result } = renderHook(() => useCanvasDropHandlers(api, false))
    const over = dragEvent()
    const drop = dragEvent()

    result.current.onDragOver(over.event)
    result.current.onDrop(drop.event)

    expect(over.preventDefault).not.toHaveBeenCalled()
    expect(addComponentAtViewportPoint).not.toHaveBeenCalled()
  })

  it('stops any drop, such as an image, from reaching Excalidraw while catching up', () => {
    const { result } = renderHook(() => useCanvasDropHandlers(api, false))
    const drop = dragEvent()

    result.current.onDropCapture(drop.event)

    expect(drop.stopPropagation).toHaveBeenCalled()
    expect(drop.preventDefault).toHaveBeenCalled()
  })

  it('lets drops through to Excalidraw when the board is editable', () => {
    const { result } = renderHook(() => useCanvasDropHandlers(api, true))
    const drop = dragEvent()

    result.current.onDropCapture(drop.event)

    expect(drop.stopPropagation).not.toHaveBeenCalled()
    expect(drop.preventDefault).not.toHaveBeenCalled()
  })
})
