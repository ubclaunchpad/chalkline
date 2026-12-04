import { CURSOR_INTERVAL_MS } from './presence'

interface Point {
  x: number
  y: number
}

interface Glide {
  from: Point
  to: Point
  start: number
}

// Two send intervals, so one late or dropped update keeps the cursor moving
// instead of stopping and then jumping.
export const GLIDE_MS = 2 * CURSOR_INTERVAL_MS

function positionAt(glide: Glide, now: number): Point {
  const t = Math.min(1, Math.max(0, (now - glide.start) / GLIDE_MS))
  return {
    x: glide.from.x + (glide.to.x - glide.from.x) * t,
    y: glide.from.y + (glide.to.y - glide.from.y) * t,
  }
}

/**
 * Remote cursors arrive about 30 times a second. Drawing them only at those
 * points looks choppy, so each cursor glides from where it is drawn to its
 * newest position, redrawn every animation frame until it arrives.
 */
export function createCursorGlide(
  draw: (positions: ReadonlyMap<string, Point>) => void,
) {
  const glides = new Map<string, Glide>()
  let frame: number | undefined

  const tick = () => {
    frame = undefined
    const now = performance.now()
    const positions = new Map<string, Point>()
    let moving = false
    for (const [id, glide] of glides) {
      positions.set(id, positionAt(glide, now))
      if (now - glide.start < GLIDE_MS) moving = true
    }
    draw(positions)
    if (moving) frame = requestAnimationFrame(tick)
  }

  return {
    /** Latest known position per client. Clients left out are removed. */
    update(targets: ReadonlyMap<string, Point>) {
      const now = performance.now()
      for (const id of glides.keys()) {
        if (!targets.has(id)) glides.delete(id)
      }
      for (const [id, to] of targets) {
        const glide = glides.get(id)
        if (!glide) {
          // A cursor seen for the first time appears where it is.
          glides.set(id, { from: to, to, start: now - GLIDE_MS })
        } else if (glide.to.x !== to.x || glide.to.y !== to.y) {
          glides.set(id, { from: positionAt(glide, now), to, start: now })
        }
      }
      frame ??= requestAnimationFrame(tick)
    },
    dispose() {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
      glides.clear()
    },
  }
}
