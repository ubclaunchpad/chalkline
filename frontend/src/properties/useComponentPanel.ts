import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types'
import { useCallback, useMemo, useState } from 'react'
import type { ComponentData } from '../catalog/catalog.ts'
import { refreshCardText } from '../cards/applyComponentChange.ts'
import { relabelComponent, type Relabelled } from './componentLabel.ts'
import {
  errorsAfterSave,
  errorsAfterSceneChange,
  visibleErrors,
  type PanelErrors,
} from './panelErrors.ts'
import {
  selectedComponent,
  type SelectedComponent,
} from './selectedComponent.ts'
import {
  readComponent,
  updateComponent,
  type ComponentChange,
} from './updateComponent.ts'

// Just what the panel uses, so tests can fake it.
export type PanelApi = Pick<
  ExcalidrawImperativeAPI,
  'getSceneElementsIncludingDeleted' | 'updateScene'
>

export interface PanelSelection extends SelectedComponent {
  // id + version + versionNonce, captured as a string because Excalidraw
  // mutates elements. The nonce catches a tied save that lost at the same
  // version. Only for skipping re-renders; not a React key.
  elementKey: string
}

export interface ComponentPanel {
  selection: PanelSelection | null
  errors: Readonly<Record<string, string>>
  onSceneChange: (
    elements: readonly OrderedExcalidrawElement[],
    appState: Pick<AppState, 'selectedElementIds'>,
  ) => void
  save: (change: ComponentChange) => void
}

// Tracks the selected component and saves panel changes to the scene.
// Saves are ignored while `editable` is false (the board is catching up),
// including a delayed name commit that fires after editing paused.
export function useComponentPanel(
  api: PanelApi | null,
  editable = true,
): ComponentPanel {
  const [selection, setSelection] = useState<PanelSelection | null>(null)
  const [panelErrors, setPanelErrors] = useState<PanelErrors | null>(null)

  // Runs on every change, pointer moves included, so it skips no-op updates.
  const onSceneChange = useCallback(
    (
      elements: readonly OrderedExcalidrawElement[],
      appState: Pick<AppState, 'selectedElementIds'>,
    ) => {
      const next: SelectedComponent | null = selectedComponent(
        elements,
        appState.selectedElementIds,
      )

      setSelection((prev: PanelSelection | null) => {
        if (!next) {
          return null
        }
        const { id, version, versionNonce } = next.element
        const elementKey = `${id}-${String(version)}-${String(versionNonce)}`
        return prev?.elementKey === elementKey ? prev : { ...next, elementKey }
      })

      setPanelErrors((prev: PanelErrors | null) =>
        errorsAfterSceneChange(
          prev,
          next ? { elementId: next.element.id, data: next.data } : null,
        ),
      )
    },
    [],
  )

  const save = useCallback(
    (change: ComponentChange) => {
      if (!api || !selection || !editable) {
        return
      }

      // Read fresh: the selection's copy may be stale.
      const elements: readonly OrderedExcalidrawElement[] =
        api.getSceneElementsIncludingDeleted()
      const element: OrderedExcalidrawElement | undefined = elements.find(
        (el: OrderedExcalidrawElement) => el.id === selection.element.id,
      )
      if (!element) {
        return
      }

      const result = updateComponent(element, change)
      const saved: ComponentData | null = readComponent(element)
      const problems: readonly string[] = result.ok ? [] : result.problems
      setPanelErrors((prev: PanelErrors | null) =>
        errorsAfterSave(prev, element.id, saved, change, problems),
      )
      if (!result.ok) {
        return
      }

      const updated: OrderedExcalidrawElement = result.element
      // Same element means nothing changed.
      if (updated === element) {
        return
      }

      // Relabel (and maybe resize) the box in the same update.
      const relabelled: Relabelled | null = relabelComponent(updated, elements)
      const replacements = new Map<string, OrderedExcalidrawElement>([
        [updated.id, relabelled?.container ?? updated],
      ])
      if (relabelled) {
        replacements.set(relabelled.label.id, relabelled.label)
      }
      // A component card's name and detail lines follow its data in the same
      // update (none for the old boxes above).
      for (const text of refreshCardText(elements, updated)) {
        replacements.set(text.id, text)
      }

      api.updateScene({
        elements: elements.map(
          (el: OrderedExcalidrawElement) => replacements.get(el.id) ?? el,
        ),
      })
    },
    [api, editable, selection],
  )

  const selectedId: string | undefined = selection?.element.id
  const errors: Readonly<Record<string, string>> = useMemo(
    () => visibleErrors(panelErrors, selectedId),
    [panelErrors, selectedId],
  )

  return { selection, errors, onSceneChange, save }
}
