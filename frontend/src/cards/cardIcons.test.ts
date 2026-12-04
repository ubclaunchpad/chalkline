import { describe, expect, it } from 'vitest'
import { canvasColor } from '../design/canvasColor.ts'
import { catalog } from '../sidebar/catalog.ts'
import { cardIconFiles, chipSvg, iconFileId } from './cardIcons.ts'
import { CARD, CARD_COLORS } from './cardLook.ts'

const decode = (dataURL: string) =>
  atob(dataURL.replace('data:image/svg+xml;base64,', ''))

describe('cardIconFiles', () => {
  const files = cardIconFiles(catalog)

  it('makes one file per kind with a fixed id', () => {
    expect(files.map((file) => file.id)).toEqual(
      catalog.map((entry) => iconFileId(entry.kind)),
    )
    expect(iconFileId('database')).toBe('chalkline-icon-database')
  })

  it('makes the same files every time, so every window agrees', () => {
    expect(cardIconFiles(catalog)).toEqual(files)
  })

  it('stores each chip as an SVG data URL', () => {
    catalog.forEach((entry, index) => {
      expect(files[index].mimeType).toBe('image/svg+xml')
      expect(decode(files[index].dataURL)).toBe(chipSvg(entry))
    })
  })
})

describe('chipSvg', () => {
  it.each(catalog.map((entry) => [entry.kind, entry] as const))(
    'draws the %s icon in dark ink on its colour',
    (_kind, entry) => {
      const svg = chipSvg(entry)

      expect(svg).toMatch(/^<svg [^>]*width="48" height="48"/)
      expect(svg).toContain(
        `<rect width="48" height="48" rx="${String(CARD.icon.radius)}" fill="${canvasColor(entry.color)}"/>`,
      )
      expect(svg).toContain(`stroke="${CARD_COLORS.chipIcon}"`)
      expect(svg).not.toContain('currentColor')
      // The icon sits in the middle of the chip, unfilled, and its own
      // <svg> wrapper is gone so the chip stays one valid SVG.
      expect(svg).toContain('<g transform="translate(12 12)" fill="none">')
      expect(svg.match(/<svg/g)).toHaveLength(1)
      expect(svg.endsWith('</g></svg>')).toBe(true)
    },
  )
})
