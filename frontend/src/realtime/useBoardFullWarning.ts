import { useCallback, useEffect, useState } from 'react'
import { useBoardConnection } from './useBoardConnection'

/**
 * Tracks whether the local client's last change was rejected because the
 * board is full. Dismissing clears it; a later `board_full` error (even
 * after dismissal) shows it again. There is no success signal to clear it
 * automatically, since the protocol sends nothing back for an accepted
 * change, so manual dismiss is the only way to clear it.
 *
 * Subscribes via the connection's own `on('error', ...)`, which supports
 * multiple independent subscribers. #51 should add its own subscription for
 * other error codes rather than extend this hook.
 *
 * Must be used inside a `BoardConnectionProvider`.
 */
export function useBoardFullWarning(): {
  visible: boolean
  dismiss: () => void
} {
  const connection = useBoardConnection()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (connection === null) return

    return connection.on('error', (message) => {
      if (message.code === 'board_full') setVisible(true)
    })
  }, [connection])

  return {
    visible,
    dismiss: useCallback(() => {
      setVisible(false)
    }, []),
  }
}
