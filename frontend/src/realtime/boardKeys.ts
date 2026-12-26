import type { HelloMessage, ServerMessage } from './messages'

type Welcome = Extract<ServerMessage, { type: 'welcome' }>

/**
 * What this page may do on the board, and the keys it can share.
 *
 * An editor of a board with keys has both keys. A viewer has only `viewKey`.
 * A board without keys, which anyone can edit, has neither.
 */
export interface BoardAccess {
  level: 'edit' | 'view'
  editKey?: string
  viewKey?: string
}

/** One page's keys for one board, made by `createBoardKeys`. */
export interface BoardKeys {
  /** The first message to send on every connection. */
  hello(): HelloMessage
  /** Records what the server allowed, and returns it with the keys to share. */
  accepted(welcome: Welcome): BoardAccess
}

const STORAGE_PREFIX = 'chalkline.boardKey.'
// 32 bytes as URL-safe base64. The last character carries only 4 bits, so just
// 16 characters can end a key. The server refuses any other ending.
const KEY_PATTERN = /^[\w-]{42}[AEIMQUYcgkosw048]$/
// Long enough to stay invalid, short enough to fit the server's hello limit, so
// a damaged link gets a clear refusal instead of endless retries.
const MAX_SENT_LENGTH = 100

function createKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

function loadKey(boardId: string): string | null {
  try {
    const saved = window.localStorage.getItem(STORAGE_PREFIX + boardId)
    return saved !== null && KEY_PATTERN.test(saved) ? saved : null
  } catch {
    return null
  }
}

function saveKey(boardId: string, key: string) {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + boardId, key)
  } catch {
    // Storage can be unavailable. The key still works for this visit, and the
    // address bar holds it once the server has accepted it.
  }
}

/** Returns the key in the page address (`#key=...`), or `null`. */
function addressKey(): string | null {
  const key = new URLSearchParams(window.location.hash.slice(1)).get('key')
  return key === null || key === '' ? null : key
}

/** Puts `key` in the page address, or takes out the one there if it's `null`. */
function showKeyInAddress(key: string | null) {
  if (addressKey() === key) return
  const url = new URL(window.location.href)
  url.hash = key === null ? '' : `key=${key}`
  // Unlike setting location.hash, this doesn't trigger `hashchange`.
  window.history.replaceState(window.history.state, '', url)
}

/**
 * Chooses the key this page presents to a board, and remembers edit keys.
 *
 * A key from someone's link is sent as `key`, which never creates a board. The
 * browser's own saved key is sent as `claim`, which makes this browser the
 * creator if the board is new.
 *
 * The choice is made once and kept in memory. If it were read again on each
 * reconnect, a second tab opening the same new board could replace the saved
 * key, and the creator would lose access for good.
 */
export function createBoardKeys(boardId: string): BoardKeys {
  const fromAddress = addressKey()
  const saved = loadKey(boardId)

  let presented: string
  let message: HelloMessage
  if (fromAddress !== null && fromAddress !== saved) {
    presented = fromAddress.slice(0, MAX_SENT_LENGTH)
    message = { type: 'hello', key: presented }
  } else {
    presented = saved ?? createKey()
    message = { type: 'hello', claim: presented }
    // Saved before connecting: if the server's reply is lost, the same claim
    // proves this browser created the board.
    if (saved === null) saveKey(boardId, presented)
  }

  return {
    hello: () => message,

    accepted({ access, viewKey }) {
      // Never save a view key: it would replace a saved edit key.
      if (access === 'view') return { level: 'view', viewKey: presented }
      if (viewKey === undefined) {
        // A board without keys. A key in the address belongs to another board,
        // left there when someone changed the board name by hand. Copying this
        // address would share that board's key.
        showKeyInAddress(null)
        return { level: 'edit' }
      }
      saveKey(boardId, presented)
      showKeyInAddress(presented)
      return { level: 'edit', editKey: presented, viewKey }
    },
  }
}
