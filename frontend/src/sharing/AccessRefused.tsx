import { IconLock } from '@tabler/icons-react'
import { ChalklineIcon } from '../design/Icon'

/**
 * Covers the canvas when the server refuses the link. The wording is the same
 * for a wrong key and a missing board, because the server doesn't say which.
 */
export function AccessRefused() {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-bg p-4">
      <div
        role="alert"
        className="max-w-sm rounded-lg border border-border bg-surface-raised p-6 text-center text-ink"
      >
        <ChalklineIcon
          icon={IconLock}
          size={32}
          className="mx-auto mb-3 text-warning"
        />
        <h1 className="text-lg font-bold">
          This link doesn&apos;t open this board
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Ask the person who shared it for a new link.
        </p>
      </div>
    </div>
  )
}
