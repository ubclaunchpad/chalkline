import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  formatZoom,
  stepZoom,
  zoomAroundCenter,
  type ViewState,
} from './zoom'

describe('stepZoom', () => {
  it.each([
    [1, 1, 1.1],
    [1, -1, 0.9],
    [0.7, 1, 0.8],
    [2.3, -1, 2.2],
  ] as const)('steps %d by %d to %d', (zoom, direction, expected) => {
    expect(stepZoom(zoom, direction)).toBe(expected)
  })

  it('does not drift after many steps', () => {
    let zoom = 1
    for (let i = 0; i < 7; i++) zoom = stepZoom(zoom, 1)
    expect(zoom).toBe(1.7)
  })

  it('stops at the minimum zoom', () => {
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM)
    expect(stepZoom(0.15, -1)).toBe(MIN_ZOOM)
  })

  it('stops at the maximum zoom', () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM)
  })
})

describe('zoomAroundCenter', () => {
  const view: ViewState = {
    scrollX: -120,
    scrollY: 45,
    width: 800,
    height: 600,
    zoom: { value: 1.5 },
  }

  /** The scene point under the centre of the canvas. */
  const centre = (v: { scrollX: number; scrollY: number; zoom: number }) => ({
    x: view.width / 2 / v.zoom - v.scrollX,
    y: view.height / 2 / v.zoom - v.scrollY,
  })

  it.each([0.5, 1, 2.7, MIN_ZOOM, MAX_ZOOM])(
    'keeps the centre still when zooming to %d',
    (next) => {
      const change = zoomAroundCenter(view, next)
      const before = centre({ ...view, zoom: view.zoom.value })
      const after = centre({ ...change, zoom: change.zoom.value })

      expect(change.zoom.value).toBe(next)
      expect(after.x).toBeCloseTo(before.x)
      expect(after.y).toBeCloseTo(before.y)
    },
  )

  it('leaves the scroll alone when the zoom does not change', () => {
    expect(zoomAroundCenter(view, 1.5)).toEqual({
      scrollX: -120,
      scrollY: 45,
      zoom: { value: 1.5 },
    })
  })
})

describe('formatZoom', () => {
  it.each([
    [1, '100%'],
    [0.1, '10%'],
    [1.1000000000000001, '110%'],
    [0.666, '67%'],
    [30, '3000%'],
  ])('shows %d as %s', (zoom, expected) => {
    expect(formatZoom(zoom)).toBe(expected)
  })
})

describe('DEFAULT_ZOOM', () => {
  it('sits on the zoom steps, so stepping from it reaches 100% exactly', () => {
    expect(stepZoom(stepZoom(DEFAULT_ZOOM, 1), 1)).toBe(1)
    expect(DEFAULT_ZOOM).toBeGreaterThanOrEqual(MIN_ZOOM)
    expect(DEFAULT_ZOOM).toBeLessThanOrEqual(MAX_ZOOM)
  })
})
