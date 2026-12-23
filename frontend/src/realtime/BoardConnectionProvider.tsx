import { useEffect, useState, type ReactNode } from 'react'
import { createBoardKeys } from './boardKeys'
import { trackCatchUp, type BoardCatchUp } from './catchUp'
import { connectToBoard, type BoardConnection } from './connection'
import {
  BoardCatchUpContext,
  BoardConnectionContext,
  syncBoardIdToUrl,
} from './useBoardConnection'

interface SharedBoard {
  connection: BoardConnection
  catchUp: BoardCatchUp
}

const reloadPage = () => {
  window.location.reload()
}

/**
 * Connects to the board in the address bar once, and shares that one
 * connection with everything inside it through `useBoardConnection()`,
 * along with its catch-up tracker (`useBoardCatchUp()`).
 *
 * In development, React Strict Mode runs the effect as setup, cleanup,
 * setup. Each cleanup closes the connection its own setup opened, so
 * exactly one connection stays open.
 *
 * Browsers don't reload when only the part after `#` changes, which is where the
 * key is. This reloads instead, so the link shown always matches the access in
 * use. `reload` can be replaced because tests can't replace `location.reload`.
 */
export function BoardConnectionProvider({
  children,
  reload = reloadPage,
}: {
  children?: ReactNode
  reload?: () => void
}) {
  const [board, setBoard] = useState<SharedBoard | null>(null)

  useEffect(() => {
    const boardId = syncBoardIdToUrl()
    const connection = connectToBoard(boardId, createBoardKeys(boardId))
    // Track catch-up before any message can arrive, so the join snapshot
    // isn't missed.
    const catchUp = trackCatchUp(connection)
    // The connection must be created here so cleanup can close it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBoard({ connection, catchUp })
    return () => {
      catchUp.dispose()
      connection.close()
    }
  }, [])

  useEffect(() => {
    window.addEventListener('hashchange', reload)
    return () => {
      window.removeEventListener('hashchange', reload)
    }
  }, [reload])

  return (
    <BoardConnectionContext value={board?.connection ?? null}>
      <BoardCatchUpContext value={board?.catchUp ?? null}>
        {children}
      </BoardCatchUpContext>
    </BoardConnectionContext>
  )
}
