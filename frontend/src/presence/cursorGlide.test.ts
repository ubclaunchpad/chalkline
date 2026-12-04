// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCursorGlide, GLIDE_MS } from './cursorGlide'

const FRAME_MS = 16

describe('createCursorGlide', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const last = (draw: ReturnType<typeof vi.fn>) =>
    draw.mock.lastCall?.[0] as ReadonlyMap<string, { x: number; y: number }>

  it('shows a new cursor where it is, then glides to each update', () => {
    const draw = vi.fn()
    const glide = createCursorGlide(draw)
    glide.update(new Map([['a', { x: 0, y: 0 }]]))
    vi.advanceTimersByTime(FRAME_MS)
    expect(last(draw).get('a')).toEqual({ x: 0, y: 0 })

    glide.update(new Map([['a', { x: 100, y: 50 }]]))
    vi.advanceTimersByTime(GLIDE_MS / 2)
    const halfway = last(draw).get('a')
    expect(halfway?.x).toBeGreaterThan(0)
    expect(halfway?.x).toBeLessThan(100)

    vi.advanceTimersByTime(GLIDE_MS)
    expect(last(draw).get('a')).toEqual({ x: 100, y: 50 })
  })

  it('stops redrawing once every cursor has arrived', () => {
    const draw = vi.fn()
    const glide = createCursorGlide(draw)
    glide.update(new Map([['a', { x: 0, y: 0 }]]))
    vi.advanceTimersByTime(FRAME_MS)
    glide.update(new Map([['a', { x: 10, y: 0 }]]))
    vi.advanceTimersByTime(GLIDE_MS + 4 * FRAME_MS)
    const calls = draw.mock.calls.length
    vi.advanceTimersByTime(1000)
    expect(draw).toHaveBeenCalledTimes(calls)
  })

  it('removes cursors that are no longer given', () => {
    const draw = vi.fn()
    const glide = createCursorGlide(draw)
    glide.update(new Map([['a', { x: 0, y: 0 }]]))
    vi.advanceTimersByTime(FRAME_MS)
    glide.update(new Map())
    vi.advanceTimersByTime(FRAME_MS)
    expect(last(draw).size).toBe(0)
  })

  it('draws nothing after dispose', () => {
    const draw = vi.fn()
    const glide = createCursorGlide(draw)
    glide.update(new Map([['a', { x: 0, y: 0 }]]))
    glide.dispose()
    vi.advanceTimersByTime(1000)
    expect(draw).not.toHaveBeenCalled()
  })
})
