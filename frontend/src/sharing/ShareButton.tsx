import { useEffect, useId, useRef, useState } from 'react'
import { IconShare } from '@tabler/icons-react'
import { ChalklineIcon } from '../design/Icon'
import type { BoardAccess } from '../realtime/boardKeys'
import {
  getBoardId,
  useBoardAccess,
  useBoardReadiness,
} from '../realtime/useBoardConnection'

const BUTTON_CLASS =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-label font-bold text-on-accent hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring active:bg-accent-pressed disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-accent'

/** Builds a link to the open board that carries `key`, if there is one. */
function boardLink(key?: string): string {
  const url = new URL(window.location.pathname, window.location.origin)
  url.searchParams.set('board', getBoardId(window.location.search))
  if (key !== undefined) url.hash = `key=${key}`
  return url.toString()
}

/** Opens the board's links. Hidden when the server has refused this page. */
export function ShareButton() {
  const access = useBoardAccess()
  const refused = useBoardReadiness() === 'refused'
  const [open, setOpen] = useState(false)
  if (refused) return null

  return (
    <>
      <button
        type="button"
        aria-label="Share board"
        aria-haspopup="dialog"
        disabled={access === null}
        onClick={() => {
          setOpen(true)
        }}
        className={BUTTON_CLASS}
      >
        <ChalklineIcon icon={IconShare} size={16} />
        <span className="hidden sm:inline">Share</span>
      </button>
      {open && access && (
        <ShareDialog
          access={access}
          onClose={() => {
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

function ShareDialog({
  access,
  onClose,
}: {
  access: BoardAccess
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    const previousFocus = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      // Excalidraw listens for keys on the whole document. Without this, Delete
      // or a tool shortcut pressed in here would act on the board behind.
      onKeyDown={(event) => {
        event.stopPropagation()
      }}
      className="m-auto w-md max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface p-6 text-ink shadow-xl backdrop:bg-black/40"
    >
      <h1 id={titleId} className="text-lg font-bold">
        Share this board
      </h1>
      <ShareLinks access={access} />
      <div className="mt-6 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="h-9 rounded-md border border-border-strong px-4 text-label font-bold hover:bg-surface-overlay focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          Close
        </button>
      </div>
    </dialog>
  )
}

function ShareLinks({
  access: { level, editKey, viewKey },
}: {
  access: BoardAccess
}) {
  if (level === 'view') {
    return (
      <>
        <p className="mt-2 text-ink-muted">You can view this board.</p>
        <LinkField
          label="View-only link"
          hint="Anyone with this link can watch, but can't change anything."
          link={boardLink(viewKey)}
        />
      </>
    )
  }
  if (editKey === undefined) {
    return (
      <>
        <p className="mt-2 text-ink-muted">
          Anyone with this board&apos;s link can edit it. View-only links are
          available on newly created boards.
        </p>
        <LinkField label="Board link" link={boardLink()} />
      </>
    )
  }
  return (
    <>
      <LinkField
        label="Edit link"
        hint="Anyone with this link can change the board."
        link={boardLink(editKey)}
      />
      <LinkField
        label="View-only link"
        hint="Anyone with this link can watch, but can't change anything."
        link={boardLink(viewKey)}
      />
      <p className="mt-4 rounded-md bg-surface-raised p-3 text-label text-ink-muted">
        Save your edit link: it can&apos;t be recovered or reset. It&apos;s also
        the address in your address bar, so copying that shares edit access.
      </p>
    </>
  )
}

function LinkField({
  label,
  hint,
  link,
}: {
  label: string
  hint?: string
  link: string
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)
  useEffect(() => {
    if (result !== 'copied') return
    const timer = setTimeout(() => {
      setResult(null)
    }, 2000)
    return () => {
      clearTimeout(timer)
    }
  }, [result])

  const copy = async () => {
    try {
      // Missing on plain-HTTP pages, and the browser can refuse.
      await navigator.clipboard.writeText(link)
      setResult('copied')
    } catch {
      setResult('failed')
      input.current?.focus()
      input.current?.select()
    }
  }

  return (
    <div className="mt-4">
      <label htmlFor={id} className="font-bold">
        {label}
      </label>
      {hint !== undefined && (
        <p id={`${id}-hint`} className="text-label text-ink-muted">
          {hint}
        </p>
      )}
      <div className="mt-1.5 flex gap-2">
        <input
          ref={input}
          id={id}
          readOnly
          value={link}
          aria-describedby={hint === undefined ? undefined : `${id}-hint`}
          className="h-9 min-w-0 flex-1 rounded-md border border-border-strong bg-bg px-2 text-label text-ink focus-visible:outline-2 focus-visible:outline-focus-ring"
        />
        <button
          type="button"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => {
            void copy()
          }}
          className={`${BUTTON_CLASS} w-20`}
        >
          {result === 'copied' ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p aria-live="polite" className="text-label text-ink-muted">
        {result === 'copied' && (
          <span className="sr-only">{`${label} copied`}</span>
        )}
        {result === 'failed' &&
          "Couldn't copy the link. It's selected, so you can copy it yourself."}
      </p>
    </div>
  )
}
