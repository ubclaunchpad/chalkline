import type { ExcalidrawProps } from '@excalidraw/excalidraw/types'
import type { NormalizedZoomValue } from '@excalidraw/excalidraw/types'
import { useCallback, useLayoutEffect, type RefObject } from 'react'
import './boardCanvas.css'
import { DEFAULT_ZOOM } from './zoom'

/** Matches `--spacing-grid` (1.25rem) in index.css. */
export const BOARD_GRID_SIZE = 20

/** Below this on-screen spacing, dots would blur into a texture. */
export const MIN_DOT_SPACING = 10

/**
 * Local view settings for the board canvas. They live in Excalidraw's app
 * state, never in the shared board document: scene sync sends elements only.
 *
 * The background is transparent so the board's `bg-canvas` token shows
 * through. Excalidraw's dark theme inverts everything drawn on its canvas, so a
 * painted navy background would come out pale.
 */
export const BOARD_INITIAL_DATA = {
  appState: {
    viewBackgroundColor: 'transparent',
    zoom: { value: DEFAULT_ZOOM as NormalizedZoomValue },
    // Image exports start with Background unchecked, so they stay transparent.
    exportBackground: false,
    gridSize: BOARD_GRID_SIZE,
    gridStep: 1,
  },
} as const satisfies ExcalidrawProps['initialData']

/**
 * Settings passed straight to Excalidraw. Forcing grid mode on turns on
 * snapping to the grid and keeps Excalidraw's grid shortcut from turning it
 * off. Our Excalidraw patch stops it drawing grid lines; the board draws dots
 * at the same points instead.
 */
export const BOARD_CANVAS_PROPS = {
  initialData: BOARD_INITIAL_DATA,
  gridModeEnabled: true,
  // The background must stay transparent for the canvas token to show.
  UIOptions: { canvasActions: { changeViewBackgroundColor: false } },
} as const satisfies Partial<ExcalidrawProps>

export interface DotGridPosition {
  /** On-screen spacing between dots, in pixels. */
  size: number
  /** Offset of the first dot from the canvas's top-left corner, in pixels. */
  x: number
  y: number
}

const wrap = (value: number, size: number) => ((value % size) + size) % size

/**
 * Where to draw the dots so they sit on Excalidraw's snapping points. A scene
 * point x appears on screen at (x + scrollX) * zoom, so grid points repeat
 * every gridSize * zoom pixels, starting at scrollX * zoom. Returns null when
 * zoomed out too far to show dots, matching Excalidraw's own cutoff.
 */
export const dotGridPosition = (
  scrollX: number,
  scrollY: number,
  zoom: number,
): DotGridPosition | null => {
  const size = BOARD_GRID_SIZE * zoom
  if (!(size >= MIN_DOT_SPACING)) return null
  return { size, x: wrap(scrollX * zoom, size), y: wrap(scrollY * zoom, size) }
}

export const applyDotGrid = (
  canvas: HTMLElement | null,
  position: DotGridPosition | null,
): void => {
  if (!canvas) return
  if (!position) {
    canvas.dataset.gridHidden = 'true'
    return
  }
  delete canvas.dataset.gridHidden
  canvas.style.setProperty('--board-grid-size', `${String(position.size)}px`)
  canvas.style.setProperty('--board-grid-x', `${String(position.x)}px`)
  canvas.style.setProperty('--board-grid-y', `${String(position.y)}px`)
}

/**
 * Keeps the dot grid under the canvas in step with pan and zoom. Returns the
 * handler for Excalidraw's `onScrollChange`, which fires on every change after
 * mount, so the grid starts where the board opens: scroll 0 at DEFAULT_ZOOM.
 * Styles are set directly so panning never re-renders React.
 */
export const useDotGrid = (canvasRef: RefObject<HTMLElement | null>) => {
  useLayoutEffect(() => {
    applyDotGrid(canvasRef.current, dotGridPosition(0, 0, DEFAULT_ZOOM))
  }, [canvasRef])
  return useCallback(
    (scrollX: number, scrollY: number, zoom: { value: number }) => {
      applyDotGrid(
        canvasRef.current,
        dotGridPosition(scrollX, scrollY, zoom.value),
      )
    },
    [canvasRef],
  )
}
