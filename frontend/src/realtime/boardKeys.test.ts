// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBoardKeys } from './boardKeys'
import type { HelloMessage } from './messages'

const STORAGE_KEY = 'chalkline.boardKey.team'
// Two well-formed keys. A key's last character is limited, and A is allowed.
const EDIT_KEY = 'e'.repeat(42) + 'A'
const OTHER_KEY = 'o'.repeat(42) + 'A'

const editor = {
  type: 'welcome',
  clientId: 'c_1',
  access: 'edit',
  viewKey: 'the-view-key',
} as const
const openBoard = { type: 'welcome', clientId: 'c_1', access: 'edit' } as const
const viewer = { type: 'welcome', clientId: 'c_1', access: 'view' } as const

const saved = () => localStorage.getItem(STORAGE_KEY)
const visit = (hash = '') => {
  window.history.replaceState(null, '', `/?board=team${hash}`)
  return createBoardKeys('team')
}
const claimOf = (hello: HelloMessage) => {
  if (!('claim' in hello)) throw new Error('expected a claim')
  return hello.claim
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('what is sent', () => {
  it.each(['', '#key='])(
    'claims with a new saved key when the address is "%s"',
    (hash) => {
      const claim = claimOf(visit(hash).hello())
      expect(claim).toMatch(/^[\w-]{43}$/)
      expect(saved()).toBe(claim)
    },
  )

  it('makes a different key each time', () => {
    const first = claimOf(visit().hello())
    localStorage.clear()
    expect(claimOf(visit().hello())).not.toBe(first)
  })

  it('claims with the saved key when the address has none', () => {
    localStorage.setItem(STORAGE_KEY, EDIT_KEY)
    expect(visit().hello()).toEqual({ type: 'hello', claim: EDIT_KEY })
  })

  it('sends a key from a link as a key, and saves nothing', () => {
    expect(visit(`#key=${EDIT_KEY}`).hello()).toEqual({
      type: 'hello',
      key: EDIT_KEY,
    })
    expect(saved()).toBeNull()
  })

  it('prefers the link over a different saved key', () => {
    localStorage.setItem(STORAGE_KEY, EDIT_KEY)
    expect(visit(`#key=${OTHER_KEY}`).hello()).toEqual({
      type: 'hello',
      key: OTHER_KEY,
    })
    expect(saved()).toBe(EDIT_KEY)
  })

  it('claims with the address key when it is the saved one', () => {
    localStorage.setItem(STORAGE_KEY, EDIT_KEY)
    expect(visit(`#key=${EDIT_KEY}`).hello()).toEqual({
      type: 'hello',
      claim: EDIT_KEY,
    })
  })

  it('replaces a saved value that is not a key', () => {
    localStorage.setItem(STORAGE_KEY, 'damaged')
    const claim = claimOf(visit().hello())
    expect(claim).not.toBe('damaged')
    expect(saved()).toBe(claim)
  })

  it('shortens a very long key, so the server can refuse it', () => {
    const hello = visit(`#key=${'x'.repeat(10_000)}`).hello()
    expect(JSON.stringify(hello).length).toBeLessThan(200)
  })

  it('keeps a separate key for each board', () => {
    const team = claimOf(visit().hello())
    expect(claimOf(createBoardKeys('other').hello())).not.toBe(team)
    expect(saved()).toBe(team)
  })
})

describe('what is kept', () => {
  it("saves an editor's key and shows it in the address", () => {
    const access = visit(`#key=${EDIT_KEY}`).accepted(editor)
    expect(access).toEqual({
      level: 'edit',
      editKey: EDIT_KEY,
      viewKey: 'the-view-key',
    })
    expect(saved()).toBe(EDIT_KEY)
    expect(window.location.hash).toBe(`#key=${EDIT_KEY}`)
  })

  it("puts a creator's claim in the address without adding history", () => {
    const keys = visit()
    const entries = window.history.length
    keys.accepted(editor)
    expect(window.location.search).toBe('?board=team')
    expect(window.location.hash).toBe(`#key=${claimOf(keys.hello())}`)
    expect(window.history.length).toBe(entries)
  })

  it('does not let a view link replace a saved edit key', () => {
    localStorage.setItem(STORAGE_KEY, EDIT_KEY)
    const access = visit(`#key=${OTHER_KEY}`).accepted(viewer)
    expect(access).toEqual({ level: 'view', viewKey: OTHER_KEY })
    expect(saved()).toBe(EDIT_KEY)
    expect(window.location.hash).toBe(`#key=${OTHER_KEY}`)
  })

  it("clears another board's key from the address of a board without keys", () => {
    const keys = visit(`#key=${OTHER_KEY}`)
    const entries = window.history.length
    expect(keys.accepted(openBoard)).toEqual({ level: 'edit' })
    expect(window.location.href).toBe(`${window.location.origin}/?board=team`)
    expect(window.history.length).toBe(entries)
    expect(saved()).toBeNull()
  })

  it('leaves the rest of the address alone on a board without keys', () => {
    visit('#section').accepted(openBoard)
    expect(window.location.hash).toBe('#section')
  })
})

describe('keeping the creator in', () => {
  it('sends the same claim after a reload before the server replied', () => {
    const first = claimOf(visit().hello())
    expect(claimOf(visit().hello())).toBe(first)
  })

  it('keeps its own claim when another tab replaces the saved one', () => {
    const tab = visit()
    const claim = claimOf(tab.hello())
    localStorage.setItem(STORAGE_KEY, OTHER_KEY)

    expect(claimOf(tab.hello())).toBe(claim) // After a dropped connection.
    tab.accepted(editor)
    expect(saved()).toBe(claim)
  })

  it('works for the visit when storage is unavailable', () => {
    const blocked = () => {
      throw new Error('storage is blocked')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)

    const keys = visit()
    const claim = claimOf(keys.hello())
    expect(claimOf(keys.hello())).toBe(claim)
    expect(keys.accepted(editor).editKey).toBe(claim)
    expect(window.location.hash).toBe(`#key=${claim}`)
  })
})
