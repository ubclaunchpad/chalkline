import type { BoardReadiness } from './catchUp'
import { useBoardReadiness } from './useBoardConnection'

const appearance: Record<BoardReadiness, { label: string; dot: string }> = {
  connecting: { label: 'Connecting…', dot: 'bg-warning' },
  'catching-up': { label: 'Catching up…', dot: 'bg-warning' },
  ready: { label: 'Connected', dot: 'bg-success' },
  reconnecting: { label: 'Reconnecting…', dot: 'bg-danger' },
  refused: { label: 'No access', dot: 'bg-danger' },
}

/**
 * A compact live-editing status for the product bar. It shows "Connected"
 * only once the room's board is on screen, never "Saved": connecting says
 * nothing about durable saving. Must be inside a `BoardConnectionProvider`.
 */
export function ConnectionStatus() {
  const { label, dot } = appearance[useBoardReadiness()]

  return (
    <div
      role="status"
      className="pointer-events-none flex h-9 items-center gap-1.5 rounded-md bg-surface-raised px-2 text-label font-bold text-ink-muted"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {label}
    </div>
  )
}
