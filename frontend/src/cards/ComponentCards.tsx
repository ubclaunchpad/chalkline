// Board-wide support for component cards: registers the icon pictures every
// card points at (scene sync sends elements, not files, so every window
// registers them), keeps Excalidraw from adding its own labels inside cards,
// keeps each card's text equal to its data, and handles renaming a card from
// the board.

import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, type RefObject } from 'react'
import { catalog } from '../sidebar/catalog.ts'
import { CardRename } from './CardRename.tsx'
import { cardIconFiles } from './cardIcons.ts'
import { useCardLabelGuard } from './useCardLabelGuard.ts'
import { useCardTextRepair } from './useCardTextRepair.ts'

interface ComponentCardsProps {
  api: ExcalidrawImperativeAPI | null
  /** The element wrapping Excalidraw. */
  canvasRef: RefObject<HTMLElement | null>
  /** False while the board is loading or reconnecting (read-only). */
  editable: boolean
}

export function ComponentCards({
  api,
  canvasRef,
  editable,
}: ComponentCardsProps) {
  useEffect(() => {
    api?.addFiles(cardIconFiles(catalog))
  }, [api])
  useCardLabelGuard(api, canvasRef)
  useCardTextRepair(api, editable)

  // Renaming only exists while the board can be edited, like the settings
  // panel's saves. If the board turns read-only (say, while reconnecting)
  // with the box open, the box goes away and what was typed is not saved.
  return editable ? <CardRename api={api} canvasRef={canvasRef} /> : null
}
