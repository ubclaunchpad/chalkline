// The icon chip on each card is an Excalidraw image element pointing at a file
// per kind: a rounded square in the kind's colour with its Figma icon drawn on
// it in dark ink. Scene sync sends elements but not files, so every window
// registers the same files (same ids, same pictures) when the board opens.

import type { FileId } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData, DataURL } from '@excalidraw/excalidraw/types'
import type { ComponentKind } from '../catalog/catalog.ts'
import { canvasColor } from '../design/canvasColor.ts'
import type { CatalogEntry } from '../sidebar/catalog.ts'
import { CARD, CARD_COLORS } from './cardLook.ts'

export const iconFileId = (kind: ComponentKind): FileId =>
  `chalkline-icon-${kind}` as FileId

// The Figma icons are 24x24 SVGs; keep what is inside their <svg> element.
const iconBody = (svg: string) =>
  svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .trim()

/** The chip as SVG markup: the kind's colour behind its icon. */
export function chipSvg(entry: CatalogEntry): string {
  const { size, radius, glyph } = CARD.icon
  const inset = (size - glyph) / 2
  const icon = iconBody(entry.icon).replaceAll(
    'currentColor',
    CARD_COLORS.chipIcon,
  )
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 ${String(size)} ${String(size)}">`,
    `<rect width="${String(size)}" height="${String(size)}" rx="${String(radius)}" fill="${canvasColor(entry.color)}"/>`,
    `<g transform="translate(${String(inset)} ${String(inset)})" fill="none">${icon}</g>`,
    '</svg>',
  ].join('')
}

/** One chip file per kind. */
export function cardIconFiles(
  entries: readonly CatalogEntry[],
): BinaryFileData[] {
  return entries.map((entry) => ({
    id: iconFileId(entry.kind),
    mimeType: 'image/svg+xml',
    dataURL: `data:image/svg+xml;base64,${btoa(chipSvg(entry))}` as DataURL,
    created: 0,
  }))
}
