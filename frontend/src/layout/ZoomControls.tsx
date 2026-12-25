import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type {
  ExcalidrawImperativeAPI,
  NormalizedZoomValue,
} from '@excalidraw/excalidraw/types'
import {
  IconFocusCentered,
  IconMinus,
  IconPlus,
  type Icon,
} from '@tabler/icons-react'
import { useId, type ReactNode } from 'react'
import { ChalklineIcon } from '../design/Icon'
import { focusExcalidraw } from '../toolbar/excalidrawAdapter'
import {
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  formatZoom,
  stepZoom,
  zoomAroundCenter,
  type ViewChange,
} from './zoom'

export type ZoomApi = Pick<
  ExcalidrawImperativeAPI,
  | 'getAppState'
  | 'getSceneElementsIncludingDeleted'
  | 'scrollToContent'
  | 'updateScene'
>

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.userAgent)

interface Shortcut {
  /** Shown in the tooltip. */
  label: string
  /** For aria-keyshortcuts. */
  keys: string
}

// Excalidraw 0.18.1's own zoom shortcuts; these controls only label them.
const mod = (key: string, ariaKey: string): Shortcut => ({
  label: `${isMac ? '⌘' : 'Ctrl'} ${key}`,
  keys: `${isMac ? 'Meta' : 'Control'}+${ariaKey}`,
})
const SHORTCUTS = {
  zoomOut: mod('−', '-'),
  zoomIn: mod('+', '='),
  fit: { label: 'Shift 1', keys: 'Shift+1' },
} satisfies Record<string, Shortcut>

const BUTTON_CLASS =
  'group relative inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-ink-muted transition-colors hover:bg-surface-overlay hover:text-ink focus-visible:outline-2 focus-visible:outline-focus-ring disabled:pointer-events-none disabled:opacity-40'

function ZoomButton({
  label,
  tooltip,
  shortcut,
  onClick,
  disabled = false,
  icon,
  children,
}: {
  label: string
  /** Defaults to the label. */
  tooltip?: string
  shortcut?: Shortcut
  onClick: () => void
  disabled?: boolean
  icon?: Icon
  children?: ReactNode
}) {
  const tooltipId = useId()
  return (
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts={shortcut?.keys}
      aria-describedby={tooltipId}
      disabled={disabled}
      onClick={(event) => {
        onClick()
        // Like the floating toolbar: a pointer click hands focus back to the
        // board so its shortcuts keep working. Keyboard users stay put.
        if (event.detail > 0) {
          focusExcalidraw(event.currentTarget.parentElement)
        }
      }}
      className={BUTTON_CLASS}
    >
      {icon ? <ChalklineIcon icon={icon} size={16} /> : children}
      <span
        id={tooltipId}
        role="tooltip"
        className="pointer-events-none absolute right-0 bottom-full z-20 mb-2 hidden rounded-sm border border-border bg-surface-overlay px-2 py-1 text-label whitespace-nowrap text-ink shadow group-hover:block group-focus-visible:block"
      >
        {tooltip ?? label}
        {shortcut && ` (${shortcut.label})`}
      </span>
    </button>
  )
}

interface ZoomControlsProps {
  api: ZoomApi | null
  /** Current zoom, from Excalidraw's onScrollChange. */
  zoom: number
}

/**
 * Bottom-right zoom controls (Figma "11 · Layout", item 5): zoom out, zoom
 * level, zoom in and recenter. Excalidraw still owns the view state.
 */
export function ZoomControls({ api, zoom }: ZoomControlsProps) {
  const apply = ({ scrollX, scrollY, zoom: next }: ViewChange) => {
    api?.updateScene({
      appState: {
        scrollX,
        scrollY,
        // stepZoom already clamps to Excalidraw's limits, which is all
        // Excalidraw's normalized-zoom brand guarantees.
        zoom: { value: next.value as NormalizedZoomValue },
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    })
  }

  const zoomBy = (direction: 1 | -1) => {
    if (!api) return
    const view = api.getAppState()
    apply(zoomAroundCenter(view, stepZoom(view.zoom.value, direction)))
  }

  const resetZoom = () => {
    if (!api) return
    apply(zoomAroundCenter(api.getAppState(), DEFAULT_ZOOM))
  }

  const fitToScreen = () => {
    if (!api) return
    const hasContent = api
      .getSceneElementsIncludingDeleted()
      .some((element) => !element.isDeleted)
    if (hasContent) {
      // Same as Excalidraw's Shift+1, which never zooms in past 100%.
      api.scrollToContent(undefined, { fitToContent: true, animate: true })
    } else {
      apply({ scrollX: 0, scrollY: 0, zoom: { value: DEFAULT_ZOOM } })
    }
  }

  const level = formatZoom(zoom)

  return (
    <div
      role="toolbar"
      aria-label="Zoom"
      // The floating toolbar moves off this area (useToolbarPosition).
      data-toolbar-avoid
      className="board-zoom-controls absolute right-4 bottom-4 z-10 flex items-center gap-0.5 rounded-lg border border-border bg-surface-raised p-[3px] font-sans text-label font-semibold shadow-lg"
    >
      <ZoomButton
        label="Zoom out"
        shortcut={SHORTCUTS.zoomOut}
        icon={IconMinus}
        disabled={zoom <= MIN_ZOOM}
        onClick={() => {
          zoomBy(-1)
        }}
      />
      <ZoomButton
        // No shortcut: Excalidraw's own reset (Ctrl/Cmd 0) goes to 100%.
        label={`Zoom ${level}, reset to ${formatZoom(DEFAULT_ZOOM)}`}
        tooltip={`Reset to ${formatZoom(DEFAULT_ZOOM)}`}
        onClick={resetZoom}
      >
        <span aria-hidden="true" className="w-9 text-center tabular-nums">
          {level}
        </span>
      </ZoomButton>
      <ZoomButton
        label="Zoom in"
        shortcut={SHORTCUTS.zoomIn}
        icon={IconPlus}
        disabled={zoom >= MAX_ZOOM}
        onClick={() => {
          zoomBy(1)
        }}
      />
      <ZoomButton
        label="Fit to screen"
        shortcut={SHORTCUTS.fit}
        icon={IconFocusCentered}
        onClick={fitToScreen}
      />
    </div>
  )
}
