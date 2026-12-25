import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BoardConnection, ConnectionStatus } from './connection'
import { mergeElements } from './sceneSync'

type Elements = readonly OrderedExcalidrawElement[]

/**
 * Whether the board on screen has caught up with the room.
 *
 * - `connecting`: no socket yet on this page.
 * - `catching-up`: the socket is open but its snapshot hasn't been applied.
 * - `ready`: the snapshot is on the board; editing is safe.
 * - `reconnecting`: the socket dropped after the board was ready once.
 * - `refused`: the server turned this link away. Nothing will be retried.
 *
 * Only `ready` allows editing, and only with edit access. Readiness is temporary page state and never
 * part of the shared board.
 */
export type BoardReadiness =
  'connecting' | 'catching-up' | 'ready' | 'reconnecting' | 'refused'

/** Puts room data on the board. Scene sync implements this. */
export interface SceneReceiver {
  /** The room's whole board. Merge it with the local board, don't replace. */
  applySnapshot(elements: Elements): void
  /** A later change from the room. */
  applyChange(elements: Elements): void
}

/** Created once per connection by `trackCatchUp`. */
export interface BoardCatchUp {
  readiness(): BoardReadiness

  /**
   * Calls `handler` each time readiness changes, not with the current value.
   *
   * @returns A function that unsubscribes the handler.
   */
  onReadiness(handler: (readiness: BoardReadiness) => void): () => void

  /**
   * Hands board data to `receiver`. Anything that arrived before it attached
   * is delivered straight away. One receiver at a time; a new one replaces
   * the old.
   *
   * @returns A function that detaches the receiver.
   */
  attach(receiver: SceneReceiver): () => void

  /** Stops listening to the connection. */
  dispose(): void
}

/**
 * Tracks when the board has caught up with its room, and holds the room's
 * snapshot until the editor can apply it.
 *
 * The server sends `welcome`, then a `snapshot`, then later `change`s
 * (docs/protocol.md). The snapshot usually arrives before Excalidraw has
 * loaded, so it can't go straight to scene sync. Call this right after
 * `connectToBoard`, before any message can arrive, so nothing is missed.
 */
export function trackCatchUp(connection: BoardConnection): BoardCatchUp {
  let readiness: BoardReadiness =
    connection.status() === 'open' ? 'catching-up' : 'connecting'
  let hasBeenReady = false
  let receiver: SceneReceiver | null = null

  // Per socket. A drop forgets both, because the next socket sends a
  // complete snapshot of its own.
  let snapshotReceived = false
  let snapshotDelivered = false
  // Data that arrived while no receiver was attached, merged by the
  // version rule. `heldSnapshot` already includes any later changes.
  let heldSnapshot: Elements | null = null
  let heldChanges: Elements = []

  const handlers = new Set<(readiness: BoardReadiness) => void>()

  function setReadiness(next: BoardReadiness) {
    if (next === readiness) return
    readiness = next
    for (const handler of [...handlers]) {
      // Like the connection's handlers: one that throws must not keep the
      // others (such as the editor's read-only switch) from hearing this.
      try {
        handler(next)
      } catch (error) {
        console.error(error)
      }
    }
  }

  function deliverSnapshot(to: SceneReceiver, elements: Elements) {
    snapshotDelivered = true
    to.applySnapshot(elements)
    hasBeenReady = true
    setReadiness('ready')
  }

  function forgetSocket() {
    snapshotReceived = false
    snapshotDelivered = false
    heldSnapshot = null
    heldChanges = []
  }

  const offStatus = connection.onStatus((status: ConnectionStatus) => {
    if (status === 'open') {
      setReadiness('catching-up')
      return
    }
    forgetSocket()
    if (status === 'refused') {
      setReadiness('refused')
      return
    }
    setReadiness(hasBeenReady ? 'reconnecting' : 'connecting')
  })

  const offSnapshot = connection.on('snapshot', ({ elements }) => {
    snapshotReceived = true
    if (receiver) {
      deliverSnapshot(receiver, elements)
    } else {
      heldSnapshot = elements
      heldChanges = []
    }
  })

  const offChange = connection.on('change', ({ elements }) => {
    // The server never sends a change before the snapshot; ignore one that
    // would otherwise be mistaken for the whole board.
    if (!snapshotReceived) return
    if (receiver && snapshotDelivered) {
      receiver.applyChange(elements)
    } else if (heldSnapshot) {
      heldSnapshot = mergeElements(heldSnapshot, elements)
    } else {
      heldChanges = mergeElements(heldChanges, elements)
    }
  })

  return {
    readiness: () => readiness,

    onReadiness(handler) {
      handlers.add(handler)
      return () => {
        handlers.delete(handler)
      }
    },

    attach(next) {
      receiver = next
      if (heldSnapshot) {
        const snapshot = heldSnapshot
        heldSnapshot = null
        deliverSnapshot(next, snapshot)
      } else if (snapshotDelivered && heldChanges.length > 0) {
        // Re-attached after the snapshot: only the changes it missed.
        const changes = heldChanges
        heldChanges = []
        next.applyChange(changes)
      }
      return () => {
        if (receiver === next) receiver = null
      }
    },

    dispose() {
      offStatus()
      offSnapshot()
      offChange()
      handlers.clear()
      receiver = null
      forgetSocket()
    },
  }
}
