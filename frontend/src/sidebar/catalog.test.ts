import { describe, expect, it } from 'vitest'
import { CATALOG } from '../catalog/catalog'
import { canvasColor, darkThemeColor } from '../design/canvasColor'
import { catalog } from './catalog'

describe('catalog icons', () => {
  it('gives every kind in the catalog an entry', () => {
    expect(catalog.map((entry) => entry.kind).sort()).toEqual(
      Object.keys(CATALOG).sort(),
    )
  })

  it.each(catalog.map((entry) => [entry.kind, entry.icon] as const))(
    'gives %s a 24x24 SVG icon drawn in currentColor',
    (_kind, icon) => {
      expect(icon.trim()).toMatch(/^<svg[\s>]/)
      expect(icon).toContain('viewBox="0 0 24 24"')
      expect(icon).toContain('currentColor')
    },
  )

  it('gives each kind a different icon', () => {
    const icons = new Set(catalog.map((entry) => entry.icon))
    expect(icons.size).toBe(catalog.length)
  })
})

describe('catalog colours', () => {
  // Largest difference in any channel, out of 255.
  const distance = (left: string, right: string) =>
    Math.max(
      ...[1, 3, 5].map((start) =>
        Math.abs(
          parseInt(left.slice(start, start + 2), 16) -
            parseInt(right.slice(start, start + 2), 16),
        ),
      ),
    )

  // Excalidraw's dark-theme filter cannot show every colour; the closest it
  // can should still read as the same colour (the old placeholder yellow was
  // 106 off and showed as peach).
  it.each(catalog.map((entry) => [entry.kind, entry.color] as const))(
    'shows %s close to its colour in dark theme',
    (_kind, color) => {
      expect(
        distance(darkThemeColor(canvasColor(color)), color),
      ).toBeLessThanOrEqual(24)
    },
  )
})
