// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  BOARD_GRID_SIZE,
  MIN_DOT_SPACING,
  applyDotGrid,
  dotGridPosition,
} from './boardCanvas'

/** Screen position of a scene point, as Excalidraw computes it. */
const toScreen = (sceneX: number, scroll: number, zoom: number) =>
  (sceneX + scroll) * zoom

describe('dotGridPosition', () => {
  it('starts at the corner with no scroll at 100%', () => {
    expect(dotGridPosition(0, 0, 1)).toEqual({ size: 20, x: 0, y: 0 })
  })

  it.each([
    [7, -13, 1],
    [-35, 12, 2],
    [123.5, -987.25, 0.75],
    [-40, -60, 1.5],
  ])(
    'puts a dot on every snapping point (scroll %d, %d, zoom %d)',
    (scrollX, scrollY, zoom) => {
      const position = dotGridPosition(scrollX, scrollY, zoom)
      if (!position) throw new Error('expected dots')
      expect(position.size).toBeCloseTo(BOARD_GRID_SIZE * zoom)

      for (const k of [-3, 0, 4]) {
        const sceneX = k * BOARD_GRID_SIZE
        const screenX = toScreen(sceneX, scrollX, zoom) - position.x
        const screenY = toScreen(sceneX, scrollY, zoom) - position.y
        // A whole number of dot spacings away from the first dot.
        expect(screenX / position.size).toBeCloseTo(
          Math.round(screenX / position.size),
        )
        expect(screenY / position.size).toBeCloseTo(
          Math.round(screenY / position.size),
        )
      }
      // The first dot is inside the canvas, never left of or above it.
      expect(position.x).toBeGreaterThanOrEqual(0)
      expect(position.x).toBeLessThan(position.size)
      expect(position.y).toBeGreaterThanOrEqual(0)
      expect(position.y).toBeLessThan(position.size)
    },
  )

  it('shows dots exactly at the minimum spacing', () => {
    const zoom = MIN_DOT_SPACING / BOARD_GRID_SIZE
    expect(dotGridPosition(0, 0, zoom)?.size).toBe(MIN_DOT_SPACING)
  })

  it('hides dots when zoomed out past the minimum spacing', () => {
    const zoom = MIN_DOT_SPACING / BOARD_GRID_SIZE - 0.01
    expect(dotGridPosition(0, 0, zoom)).toBeNull()
  })

  it('hides dots for an invalid zoom', () => {
    expect(dotGridPosition(0, 0, Number.NaN)).toBeNull()
  })
})

describe('applyDotGrid', () => {
  it('sets the spacing and offset on the canvas', () => {
    const canvas = document.createElement('div')

    applyDotGrid(canvas, { size: 40, x: 10, y: 24 })

    expect(canvas.style.getPropertyValue('--board-grid-size')).toBe('40px')
    expect(canvas.style.getPropertyValue('--board-grid-x')).toBe('10px')
    expect(canvas.style.getPropertyValue('--board-grid-y')).toBe('24px')
    expect(canvas.dataset.gridHidden).toBeUndefined()
  })

  it('hides the dots, then shows them again', () => {
    const canvas = document.createElement('div')

    applyDotGrid(canvas, null)
    expect(canvas.dataset.gridHidden).toBe('true')

    applyDotGrid(canvas, { size: 20, x: 0, y: 0 })
    expect(canvas.dataset.gridHidden).toBeUndefined()
  })

  it('does nothing before the canvas mounts', () => {
    expect(() => {
      applyDotGrid(null, { size: 20, x: 0, y: 0 })
    }).not.toThrow()
  })
})
