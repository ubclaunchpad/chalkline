import { useCallback } from 'react'
import type { DragEvent } from 'react'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { addComponentAtViewportPoint } from './addComponent'
import { catalog, COMPONENT_DRAG_MIME } from './catalog'

/**
 * Drop handlers for the element wrapping the Excalidraw canvas: dragging a
 * sidebar kind onto the board adds it where it was dropped.
 *
 * While `editable` is false (the board is still catching up) every drop is
 * refused, including image and file drops. Excalidraw's own drop handler
 * ignores view mode, so `onDropCapture` stops the event before it gets there.
 */
export function useCanvasDropHandlers(
  api: ExcalidrawImperativeAPI | null,
  editable = true,
): {
  onDragOver: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
  onDropCapture: (event: DragEvent) => void
} {
  const onDragOver = useCallback(
    (event: DragEvent) => {
      if (editable && event.dataTransfer.types.includes(COMPONENT_DRAG_MIME)) {
        event.preventDefault()
      }
    },
    [editable],
  )

  const onDrop = useCallback(
    (event: DragEvent) => {
      const kind = event.dataTransfer.getData(COMPONENT_DRAG_MIME)
      const entry = catalog.find((candidate) => candidate.kind === kind)
      if (!api || !entry || !editable) {
        return
      }
      event.preventDefault()
      addComponentAtViewportPoint(api, entry, {
        clientX: event.clientX,
        clientY: event.clientY,
      })
    },
    [api, editable],
  )

  const onDropCapture = useCallback(
    (event: DragEvent) => {
      if (editable) return
      // Also stops the browser from opening a dropped file in the tab.
      event.preventDefault()
      event.stopPropagation()
    },
    [editable],
  )

  return { onDragOver, onDrop, onDropCapture }
}
