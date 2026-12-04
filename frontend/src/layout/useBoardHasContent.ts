import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useCallback, useSyncExternalStore } from 'react'

export type SceneContentApi = Pick<
  ExcalidrawImperativeAPI,
  'getSceneElementsIncludingDeleted' | 'onChange'
>

const noSubscription = () => () => undefined

/** True once the board has any shape that is not deleted. */
export const useBoardHasContent = (api: SceneContentApi | null): boolean => {
  const subscribe = useCallback(
    (notify: () => void) => api?.onChange(notify) ?? noSubscription(),
    [api],
  )
  return useSyncExternalStore(api ? subscribe : noSubscription, () =>
    // Before the editor loads, assume content so the hint never flashes.
    api
      ? api.getSceneElementsIncludingDeleted().some((e) => !e.isDeleted)
      : true,
  )
}
