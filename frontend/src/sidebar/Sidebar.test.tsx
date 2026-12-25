// @vitest-environment jsdom
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COMPONENT_DRAG_MIME, catalog } from './catalog'
import { COMPONENT_GROUPS } from './groups'
import { Sidebar } from './Sidebar'

const addComponentAtCenter = vi.hoisted(() => vi.fn())
vi.mock('./addComponent', () => ({ addComponentAtCenter }))

afterEach(() => {
  cleanup()
  addComponentAtCenter.mockClear()
})

const api = {} as ExcalidrawImperativeAPI

const renderPanel = (onClose = vi.fn()) => {
  render(<Sidebar excalidrawAPI={api} onClose={onClose} />)
  return {
    onClose,
    search: screen.getByRole<HTMLInputElement>('searchbox', {
      name: 'Search components',
    }),
    tiles: () => screen.queryAllByRole('button', { name: /^Add / }),
  }
}

describe('Sidebar', () => {
  it('shows every component as a tile under its group heading', () => {
    const { tiles } = renderPanel()

    expect(tiles()).toHaveLength(catalog.length)
    for (const group of COMPONENT_GROUPS) {
      const section = screen.getByRole('region', { name: group.label })
      expect(within(section).getAllByRole('button')).toHaveLength(
        group.kinds.length,
      )
    }
  })

  it('gives each tile its name, description and a decorative icon', () => {
    renderPanel()
    const tile = screen.getByRole('button', {
      name: 'Add Database: Stores data durably and answers queries about it.',
    })

    expect(tile.textContent).toBe('Database')
    expect(tile.title).toBe('Stores data durably and answers queries about it.')
    const icon = tile.querySelector<HTMLElement>('[data-component-icon]')
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    // Accent for every kind; kind colours are for cards on the board.
    expect(icon?.className).toContain('bg-accent')
    expect(icon?.style.backgroundColor).toBe('')
    // The same Figma icon the catalog gives the database card.
    const database = catalog.find((entry) => entry.kind === 'database')
    expect(icon?.style.mask).toContain(
      encodeURIComponent(database?.icon ?? '?'),
    )
  })

  it('filters tiles and hides empty groups as you search', () => {
    const { search, tiles } = renderPanel()

    fireEvent.change(search, { target: { value: 'pub' } })

    expect(tiles().map((tile) => tile.textContent)).toEqual(['Pub/sub'])
    expect(screen.getAllByRole('region')).toHaveLength(1)
    expect(screen.getByRole('region', { name: 'Messaging' })).toBeDefined()
  })

  it('says when nothing matches', () => {
    const { search, tiles } = renderPanel()

    fireEvent.change(search, { target: { value: '  zzz ' } })

    expect(tiles()).toHaveLength(0)
    const status = screen.getByRole('status')
    expect(within(status).getByText('No components match “zzz”')).toBeDefined()
    expect(
      within(status).getByText('Check the spelling or try another word.'),
    ).toBeDefined()
  })

  it('clears the search on the first Escape and closes on the next', () => {
    const { search, tiles, onClose } = renderPanel()
    fireEvent.change(search, { target: { value: 'cache' } })

    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search.value).toBe('')
    expect(tiles()).toHaveLength(catalog.length)
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(search, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes from a tile with Escape', () => {
    const { tiles, onClose } = renderPanel()

    fireEvent.keyDown(tiles()[0], { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('has no close button of its own, as in Figma', () => {
    renderPanel()

    expect(screen.queryByRole('button', { name: /^close/i })).toBeNull()
  })

  it('adds a component at the centre when a tile is clicked', () => {
    renderPanel()

    fireEvent.click(screen.getByRole('button', { name: /^Add Cache:/ }))

    expect(addComponentAtCenter).toHaveBeenCalledWith(
      api,
      expect.objectContaining({ kind: 'cache' }),
    )
  })

  it('carries the kind when a tile is dragged', () => {
    renderPanel()
    const setData = vi.fn()
    const dataTransfer = { setData, effectAllowed: '' }

    fireEvent.dragStart(screen.getByRole('button', { name: /^Add Queue:/ }), {
      dataTransfer,
    })

    expect(setData).toHaveBeenCalledWith(COMPONENT_DRAG_MIME, 'queue')
    expect(dataTransfer.effectAllowed).toBe('copy')
  })

  it('does nothing on click before the editor loads', () => {
    render(<Sidebar excalidrawAPI={null} onClose={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /^Add Cache:/ }))

    expect(addComponentAtCenter).not.toHaveBeenCalled()
  })

  it('disables the tiles but keeps search while the board catches up', () => {
    render(<Sidebar excalidrawAPI={api} disabled onClose={vi.fn()} />)
    const cache = screen.getByRole<HTMLButtonElement>('button', {
      name: /^Add Cache:/,
    })

    expect(cache.disabled).toBe(true)
    expect(cache.getAttribute('draggable')).toBe('false')
    fireEvent.click(cache)
    expect(addComponentAtCenter).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'queue' },
    })
    expect(screen.queryByRole('button', { name: /^Add Cache:/ })).toBeNull()
  })
})
