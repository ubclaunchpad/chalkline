import { useBoardFullWarning } from './useBoardFullWarning'

/**
 * A dismissable banner telling the sender their latest shape(s) weren't
 * shared because the board is full. Must be inside a `BoardConnectionProvider`.
 */
export function BoardFullWarning() {
  const { visible, dismiss } = useBoardFullWarning()
  if (!visible) return null

  return (
    <div
      role="alert"
      className="absolute top-28 right-4 z-10 flex items-center gap-3 rounded-full bg-amber-50/95 px-3 py-1 text-sm text-amber-800 shadow"
    >
      <span>Board is full — new shapes aren't being shared.</span>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="text-amber-800/70 hover:text-amber-800"
      >
        ×
      </button>
    </div>
  )
}
