import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { IconSearch } from '@tabler/icons-react'
import { useId, useState } from 'react'
import { ChalklineIcon } from '../design/Icon'
import { addComponentAtCenter } from './addComponent'
import {
  COMPONENT_DRAG_MIME,
  COMPONENT_SIDEBAR_ID,
  type CatalogEntry,
} from './catalog'
import { COMPONENT_ICONS } from './componentIcons'
import { groupEntries } from './groups'

interface SidebarProps {
  excalidrawAPI: ExcalidrawImperativeAPI | null
  // True while the board catches up; components can't be added then.
  disabled?: boolean
  onClose: () => void
}

/**
 * The components panel (Figma "10 · Components for core features", item 1):
 * a raised card with a search box and accent icon tiles grouped by type. The
 * top bar and the toolbar's Components button open and close it, and Escape
 * closes it from inside. On narrow screens BoardLayout floats its wrapper over
 * the canvas and draws the card's border instead.
 */
export function Sidebar({
  excalidrawAPI,
  disabled = false,
  onClose,
}: SidebarProps) {
  const [query, setQuery] = useState('')
  const searchId = useId()
  const groups = groupEntries(query)

  return (
    <aside
      id={COMPONENT_SIDEBAR_ID}
      aria-label="Components"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
      className="flex h-full w-full shrink-0 flex-col bg-surface-raised text-ink md:m-3 md:h-[calc(100%-1.5rem)] md:w-64 md:rounded-xl md:border md:border-border md:shadow-xl"
    >
      <h2 className="shrink-0 px-4 pt-4 pb-2 text-lg leading-[1.625rem] font-bold">
        Components
      </h2>

      <div className="shrink-0 px-4 pb-1">
        <label htmlFor={searchId} className="sr-only">
          Search components
        </label>
        <input
          id={searchId}
          type="search"
          value={query}
          placeholder="Search components"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          onKeyDown={(event) => {
            // The first Escape clears the search; the next one closes.
            if (event.key === 'Escape' && query) {
              event.stopPropagation()
              setQuery('')
            }
          }}
          className="h-8 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring [&::-webkit-search-cancel-button]:hidden"
        />
      </div>

      <div
        id="component-sidebar-list"
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-4"
      >
        {groups.length === 0 ? (
          <NoMatches query={query.trim()} />
        ) : (
          groups.map(({ group, entries }) => (
            <section
              key={group.id}
              aria-labelledby={`${searchId}-${group.id}`}
              className="mt-3"
            >
              <h3
                id={`${searchId}-${group.id}`}
                className="mb-2 text-label font-semibold text-ink-muted"
              >
                {group.label}
              </h3>
              <ul className="grid grid-cols-3 gap-2">
                {entries.map((entry) => (
                  <li key={entry.kind}>
                    <ComponentTile
                      entry={entry}
                      excalidrawAPI={excalidrawAPI}
                      disabled={disabled}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </aside>
  )
}

/** Frame 09's empty search: say what happened and what to try next. */
function NoMatches({ query }: { query: string }) {
  return (
    <div
      role="status"
      className="flex flex-col items-center gap-1 px-2 pt-8 text-center"
    >
      <span className="mb-1 text-ink-muted">
        <ChalklineIcon icon={IconSearch} size={22} />
      </span>
      <p className="font-bold">No components match “{query}”</p>
      <p className="text-label text-ink-muted">
        Check the spelling or try another word.
      </p>
    </div>
  )
}

function ComponentIcon({ src }: { src: string }) {
  // The Figma icons draw in currentColor, which an <img> cannot recolour.
  // Masking an accent-coloured box with the SVG gives the same result. Kind
  // colours belong to the icon chip on board cards (#79), not the panel.
  const mask = `url("${src}") center / contain no-repeat`
  return (
    <span
      aria-hidden="true"
      data-component-icon
      className="block size-5 bg-accent"
      style={{ mask, WebkitMask: mask }}
    />
  )
}

function ComponentTile({
  entry,
  excalidrawAPI,
  disabled,
}: {
  entry: CatalogEntry
  excalidrawAPI: ExcalidrawImperativeAPI | null
  disabled: boolean
}) {
  return (
    <button
      type="button"
      draggable={!disabled}
      disabled={disabled}
      onDragStart={(event) => {
        event.dataTransfer.setData(COMPONENT_DRAG_MIME, entry.kind)
        event.dataTransfer.effectAllowed = 'copy'
      }}
      onClick={() => {
        if (excalidrawAPI) {
          addComponentAtCenter(excalidrawAPI, entry)
        }
      }}
      aria-label={`Add ${entry.label}: ${entry.description}`}
      title={entry.description}
      className="flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-md border border-border bg-surface px-1 py-2 text-center transition-colors hover:border-border-strong hover:bg-surface-overlay focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring active:bg-surface-selected disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border disabled:hover:bg-surface disabled:active:bg-surface"
    >
      <ComponentIcon src={COMPONENT_ICONS[entry.kind]} />
      <span className="line-clamp-2 text-xs leading-[0.875rem] text-ink-muted">
        {entry.label}
      </span>
    </button>
  )
}
