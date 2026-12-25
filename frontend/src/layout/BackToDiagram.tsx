import {
  CaptureUpdateAction,
  getCommonBounds,
  getVisibleSceneBounds,
} from '@excalidraw/excalidraw'
import type { ElementsMap } from '@excalidraw/excalidraw/element/types'
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types'
import { IconFocusCentered, IconX } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { ChalklineIcon } from '../design/Icon'
import { focusExcalidraw } from '../toolbar/excalidrawAdapter'

type View = Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'>

// Excalidraw's scrolledOutside flips as soon as the last shape leaves the
// screen. Allow one extra viewport in each direction before offering help.
function distanceToDiagram(elements: ElementsMap, state: AppState) {
  const [left, top, right, bottom] = getVisibleSceneBounds(state)
  let near = false
  for (const element of elements.values()) {
    // Measure each shape separately. Two distant groups can have a whole
    // empty screen between them, inside their combined bounding box.
    const [x1, y1, x2, y2] = getCommonBounds([element], elements)
    const dx = Math.max(left - x2, x1 - right)
    const dy = Math.max(top - y2, y1 - bottom)
    if (dx < 0 && dy < 0) return 'visible'
    if (dx <= right - left && dy <= bottom - top) near = true
  }
  return near ? 'near' : 'far'
}

export function BackToDiagram({
  api,
}: {
  api: ExcalidrawImperativeAPI | null
}) {
  const toast = useRef<HTMLDivElement>(null)
  const lastView = useRef<View | null>(null)
  const dismissed = useRef(false)
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (!api) return
    // Keep the index for bound labels across pans. getSceneElements excludes
    // deleted shapes and Excalidraw replaces its array on scene changes.
    let scene: ReturnType<typeof api.getSceneElements> | undefined
    let elements: ElementsMap = new Map()
    const check = () => {
      const state = api.getAppState()
      if (state.isLoading || !state.width || !state.height) return
      const live = api.getSceneElements()
      if (live !== scene) {
        scene = live
        elements = new Map(live.map((el) => [el.id, el]))
      }
      if (!elements.size) {
        lastView.current = null
        setShow(false)
        return
      }
      const distance = distanceToDiagram(elements, state)
      if (distance === 'visible') {
        const { scrollX, scrollY, zoom } = state
        lastView.current = { scrollX, scrollY, zoom }
        dismissed.current = false
        setShow(false)
      } else if (distance === 'far' && !dismissed.current) {
        setShow(true)
      }
      // In the near zone leave the toast as it was until content reappears.
    }
    check()
    return api.onChange(check)
  }, [api])

  function close() {
    setShow(false)
    focusExcalidraw(toast.current)
  }

  function goBack() {
    if (!api) return
    const view = lastView.current
    const elements = new Map(api.getSceneElements().map((el) => [el.id, el]))
    // A collaborator may have moved the diagram, or the canvas may be smaller.
    if (
      view &&
      distanceToDiagram(elements, { ...api.getAppState(), ...view }) ===
        'visible'
    ) {
      api.updateScene({
        appState: view,
        captureUpdate: CaptureUpdateAction.NEVER,
      })
    } else {
      // Without fitToContent, Excalidraw centres a nearby element if the
      // diagram is wider than the viewport, avoiding gaps between groups.
      api.scrollToContent(undefined, { animate: false })
    }
    close()
  }

  return (
    <div
      ref={toast}
      aria-live="polite"
      className="diagram-return absolute top-3 right-3 z-20"
    >
      {show && (
        <div className="flex items-center gap-1 rounded-lg border border-border-strong bg-surface-raised p-1 shadow-lg">
          <button
            type="button"
            className="flex h-9 items-center gap-1.5 rounded-md bg-accent px-3 text-body font-bold text-on-accent hover:bg-accent-hover active:bg-accent-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            onClick={goBack}
          >
            <ChalklineIcon icon={IconFocusCentered} size={18} />
            Back to diagram
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            className="inline-flex size-9 items-center justify-center rounded-md text-ink hover:bg-surface-overlay focus-visible:outline-2 focus-visible:outline-focus-ring"
            onClick={() => {
              dismissed.current = true
              close()
            }}
          >
            <ChalklineIcon icon={IconX} size={18} />
          </button>
        </div>
      )}
    </div>
  )
}
