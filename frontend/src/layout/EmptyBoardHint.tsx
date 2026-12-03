import { IconPlus } from '@tabler/icons-react'
import { ChalklineIcon } from '../design/Icon'
import { useBoardHasContent, type SceneContentApi } from './useBoardHasContent'

interface EmptyBoardHintProps {
  api: SceneContentApi | null
  onAddComponent: () => void
}

/** Figma "09 · On the board": a chalk-style arrow towards the toolbar. */
function ChalkArrow() {
  return (
    <svg
      aria-hidden="true"
      data-empty-board-arrow
      viewBox="0 0 120 60"
      width="120"
      height="60"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="empty-board-arrow absolute -top-[3.875rem] -left-1 text-ink-muted"
    >
      <path d="M112 40C88 52 48 50 14 20" />
      <path d="M14 20L27 22M14 20L17 33" />
    </svg>
  )
}

/**
 * Shown in the middle of an empty board, following Figma "09 · On the
 * board": one handwritten line, an arrow towards the toolbar, and the next
 * step. 
 */
export function EmptyBoardHint({ api, onAddComponent }: EmptyBoardHintProps) {
  const hasContent = useBoardHasContent(api)
  if (hasContent) return null

  return (
    <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center p-4">
      <div className="relative flex w-[19rem] max-w-full flex-col items-center gap-3 text-center">
        <ChalkArrow />
        <p className="font-handwriting text-handwriting text-ink">
          start by dragging a component onto the board
        </p>
        <button
          type="button"
          onClick={onAddComponent}
          className="pointer-events-auto inline-flex h-7 items-center gap-2 rounded-md border border-border-strong bg-surface px-3 font-sans text-label font-semibold text-ink transition-colors hover:bg-surface-overlay focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring active:bg-surface-selected"
        >
          <ChalklineIcon icon={IconPlus} size={16} />
          Add component
        </button>
      </div>
    </div>
  )
}
