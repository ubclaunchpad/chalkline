// Excalidraw 0.18.1's zoom limits and step (constants.ts). They are not part of
// its public exports, so keep them in step when upgrading.
export const ZOOM_STEP = 0.1
export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 30

export interface ViewState {
  scrollX: number
  scrollY: number
  width: number
  height: number
  zoom: { value: number }
}

export interface ViewChange {
  scrollX: number
  scrollY: number
  zoom: { value: number }
}

/** One zoom step in or out, clamped and rounded so steps never drift. */
export const stepZoom = (zoom: number, direction: 1 | -1): number => {
  const next = Math.round((zoom + direction * ZOOM_STEP) * 10) / 10
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
}

/**
 * Changes the zoom while keeping the point at the centre of the canvas still,
 * like Excalidraw's own zoom buttons. A scene point x sits on screen at
 * (x + scrollX) * zoom, so the centre's scene point is width / 2 / zoom -
 * scrollX before and after.
 */
export const zoomAroundCenter = (
  view: ViewState,
  nextZoom: number,
): ViewChange => {
  const zoom = view.zoom.value
  return {
    scrollX: view.scrollX + view.width / 2 / nextZoom - view.width / 2 / zoom,
    scrollY: view.scrollY + view.height / 2 / nextZoom - view.height / 2 / zoom,
    zoom: { value: nextZoom },
  }
}

export const formatZoom = (zoom: number): string =>
  `${String(Math.round(zoom * 100))}%`
