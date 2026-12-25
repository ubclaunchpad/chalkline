import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
} from 'react'
import type { BoardAccess } from './boardKeys'
import type { BoardCatchUp, BoardReadiness } from './catchUp'
import type { BoardConnection, ConnectionStatus } from './connection'

export const DEFAULT_BOARD_ID = 'demo'

export function getBoardId(search: string): string {
  const board = new URLSearchParams(search).get('board')
  return board === null || board === '' ? DEFAULT_BOARD_ID : board
}

// Makes the address bar show the board in use, without reloading the page.
// eg. empty ?board= --> url changes to ?board=demo
export function syncBoardIdToUrl(): string {
  const url = new URL(window.location.href)
  const boardId = getBoardId(url.search)
  if (url.searchParams.get('board') !== boardId) {
    url.searchParams.set('board', boardId)
    window.history.replaceState(window.history.state, '', url)
  }
  return boardId
}

// `undefined` means there is no provider above; `null` means the provider
// hasn't connected yet.
export const BoardConnectionContext = createContext<
  BoardConnection | null | undefined
>(undefined)

/**
 * Returns the board connection shared by `BoardConnectionProvider`.
 *
 * It is `null` on the first render, before the provider's effect has
 * connected. Throws when used outside a `BoardConnectionProvider`.
 */
export function useBoardConnection(): BoardConnection | null {
  const connection = useContext(BoardConnectionContext)
  if (connection === undefined) {
    throw new Error(
      'useBoardConnection must be used inside BoardConnectionProvider',
    )
  }
  return connection
}

/**
 * Returns the shared connection's status and re-renders when it changes.
 *
 * It is `connecting` before the provider has connected. Throws when used
 * outside a `BoardConnectionProvider`.
 */
export function useConnectionStatus(): ConnectionStatus {
  const connection = useBoardConnection()
  // Kept the same between renders, so React doesn't resubscribe each time.
  const subscribe = useCallback(
    (onChange: () => void) =>
      connection ? connection.onStatus(onChange) : () => undefined,
    [connection],
  )
  return useSyncExternalStore(
    subscribe,
    () => connection?.status() ?? 'connecting',
  )
}

/**
 * Returns what this page may do on the board and the keys it can share,
 * re-rendering when that changes. It is `null` until the server has decided and
 * after a refusal. Throws outside a `BoardConnectionProvider`.
 */
export function useBoardAccess(): BoardAccess | null {
  const connection = useBoardConnection()
  const subscribe = useCallback(
    (onChange: () => void) =>
      connection ? connection.onAccess(onChange) : () => undefined,
    [connection],
  )
  return useSyncExternalStore(subscribe, () => connection?.access() ?? null)
}

export const BoardCatchUpContext = createContext<
  BoardCatchUp | null | undefined
>(undefined)

/**
 * Returns the catch-up tracker for the shared connection, or `null` before
 * the provider has connected. Throws outside a `BoardConnectionProvider`.
 */
export function useBoardCatchUp(): BoardCatchUp | null {
  const catchUp = useContext(BoardCatchUpContext)
  if (catchUp === undefined) {
    throw new Error(
      'useBoardCatchUp must be used inside BoardConnectionProvider',
    )
  }
  return catchUp
}

/**
 * Returns whether the board has caught up with its room, re-rendering when
 * that changes. Only `ready` means the board is safe to edit, which also needs
 * edit access (`useBoardAccess`). It is `connecting` before the provider has
 * connected.
 */
export function useBoardReadiness(): BoardReadiness {
  const catchUp = useBoardCatchUp()
  const subscribe = useCallback(
    (onChange: () => void) =>
      catchUp ? catchUp.onReadiness(onChange) : () => undefined,
    [catchUp],
  )
  return useSyncExternalStore(
    subscribe,
    () => catchUp?.readiness() ?? 'connecting',
  )
}
