import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import { useCallback, useEffect, useRef } from 'react'
import type { BoardCatchUp, SceneReceiver } from './catchUp'
import type { BoardConnection } from './connection'
import {
  changedElements,
  createRemoteUpdateTracker,
  localWinners,
  mergeElements,
} from './sceneSync'

export const SCENE_SEND_INTERVAL_MS = 50

export interface SceneSyncApi {
  getSceneElementsIncludingDeleted: () => readonly OrderedExcalidrawElement[]
  updateScene: (scene: {
    elements: readonly OrderedExcalidrawElement[]
    captureUpdate: typeof CaptureUpdateAction.NEVER
  }) => void
}

interface SceneSyncControllerOptions {
  api: SceneSyncApi
  send: (elements: readonly OrderedExcalidrawElement[]) => void
  intervalMs?: number
}

/** Receives room data through `SceneReceiver` and sends local edits. */
export interface SceneSyncController extends SceneReceiver {
  onSceneChange(elements: readonly OrderedExcalidrawElement[]): void
  dispose(): void
}

interface ElementVersion {
  version: number
  versionNonce: number
}

const snapshotVersions = (
  elements: readonly OrderedExcalidrawElement[],
): Map<string, ElementVersion> =>
  new Map(
    elements.map((element) => [
      element.id,
      { version: element.version, versionNonce: element.versionNonce },
    ]),
  )

const changedSince = (
  previous: ReadonlyMap<string, ElementVersion>,
  elements: readonly OrderedExcalidrawElement[],
): OrderedExcalidrawElement[] =>
  elements.filter((element) => {
    const version = previous.get(element.id)
    return (
      version?.version !== element.version ||
      version.versionNonce !== element.versionNonce
    )
  })

/** Coordinates Excalidraw scene changes with one board connection. */
export const createSceneSyncController = ({
  api,
  send,
  intervalMs = SCENE_SEND_INTERVAL_MS,
}: SceneSyncControllerOptions): SceneSyncController => {
  // Excalidraw mutates active elements in place, so retaining its element
  // objects would also mutate our "previous" scene and hide later versions.
  let previousVersions = snapshotVersions(
    api.getSceneElementsIncludingDeleted(),
  )
  let pendingElements: OrderedExcalidrawElement[] = []
  let sendTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  const remoteUpdates = createRemoteUpdateTracker()

  const flushPendingElements = () => {
    sendTimer = undefined
    const elements = pendingElements
    pendingElements = []

    if (!disposed && elements.length > 0) {
      send(elements)
    }
  }

  const queueElements = (elements: readonly OrderedExcalidrawElement[]) => {
    if (elements.length === 0) return

    pendingElements = mergeElements(pendingElements, elements)
    sendTimer ??= setTimeout(flushPendingElements, intervalMs)
  }

  // Merges room elements into the board, outside undo history, and remembers
  // them so the resulting onChange doesn't send them back.
  const applyRemote = (
    incoming: readonly OrderedExcalidrawElement[],
  ): readonly OrderedExcalidrawElement[] => {
    const local = api.getSceneElementsIncludingDeleted()
    const merged = mergeElements(local, incoming)
    const appliedRemoteElements = changedElements(local, merged)
    if (appliedRemoteElements.length === 0) return local

    remoteUpdates.remember(appliedRemoteElements)
    api.updateScene({
      elements: merged,
      captureUpdate: CaptureUpdateAction.NEVER,
    })
    return merged
  }

  return {
    applyChange(incoming) {
      if (disposed) return
      applyRemote(incoming)
    },

    applySnapshot(snapshot) {
      if (disposed) return
      // Merge, never replace: the local board may hold edits the room missed.
      const merged = applyRemote(snapshot)
      // Send those edits now, e.g. a batch that was dropped with the old
      // socket. The version rule keeps a room deletion from being undone.
      queueElements(localWinners(merged, snapshot))
    },

    onSceneChange(elements) {
      if (disposed) return

      const changes = changedSince(previousVersions, elements)
      previousVersions = snapshotVersions(elements)
      queueElements(remoteUpdates.filter(changes))
    },

    dispose() {
      if (disposed) return

      disposed = true
      clearTimeout(sendTimer)
      sendTimer = undefined
      pendingElements = []
      remoteUpdates.clear()
    },
  }
}

export type EditorLoadApi = Pick<
  ExcalidrawImperativeAPI,
  'getAppState' | 'onChange'
>

/**
 * Calls `callback` once Excalidraw has finished loading its initial scene.
 *
 * Excalidraw hands out its API before that load finishes, and the load ends
 * by replacing every element with `initialData`'s (none, here). A board
 * applied earlier would be wiped while the status already says Connected.
 *
 * @returns A function that cancels the wait.
 */
export function whenEditorLoaded(
  api: EditorLoadApi,
  callback: () => void,
): () => void {
  if (!api.getAppState().isLoading) {
    callback()
    return () => undefined
  }
  // Excalidraw only reports changes once loading is over, but check anyway.
  const unsubscribe = api.onChange((_elements, appState) => {
    if (appState.isLoading) return
    unsubscribe()
    callback()
  })
  return unsubscribe
}

/**
 * Connects Excalidraw's `onChange` callback to the shared board connection.
 * Room data arrives through `catchUp`, which holds the join snapshot until
 * Excalidraw has loaded.
 */
export const useSceneSync = (
  connection: BoardConnection | null,
  catchUp: BoardCatchUp | null,
  api: ExcalidrawImperativeAPI | null,
): ((elements: readonly OrderedExcalidrawElement[]) => void) => {
  const controllerRef = useRef<SceneSyncController | null>(null)

  useEffect(() => {
    if (connection === null || catchUp === null || api === null) return

    let controller: SceneSyncController | null = null
    let detach: (() => void) | null = null
    // Until Excalidraw has loaded, catchUp holds the snapshot and the board
    // stays read-only.
    const cancelWait = whenEditorLoaded(api, () => {
      const started = createSceneSyncController({
        api,
        send: (elements) => {
          connection.send({ type: 'change', elements })
        },
      })
      controller = started
      controllerRef.current = started
      detach = catchUp.attach(started)
    })

    return () => {
      cancelWait()
      detach?.()
      if (controller === null) return
      controller.dispose()
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
    }
  }, [api, catchUp, connection])

  return useCallback((elements) => {
    controllerRef.current?.onSceneChange(elements)
  }, [])
}
