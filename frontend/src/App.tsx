import { useCallback, useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction, Excalidraw } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from '@excalidraw/excalidraw/types'
import { ComponentCards } from './cards/ComponentCards'
import { DEFAULT_THEME } from './design/theme'
import { BoardLayout } from './layout/BoardLayout'
import { TopBar } from './layout/TopBar'
import { loadIdentity, saveIdentity } from './presence/identity'
import { NameDialog } from './presence/NameDialog'
import { ParticipantAvatars } from './presence/ParticipantAvatars'
import './presence/presence.css'
import { usePresence } from './presence/usePresence'
import { PropertyPanel } from './properties/PropertyPanel'
import { useComponentPanel } from './properties/useComponentPanel'
import { BoardConnectionProvider } from './realtime/BoardConnectionProvider'
import { ConnectionStatus } from './realtime/ConnectionStatus'
import {
  getBoardId,
  useBoardAccess,
  useBoardCatchUp,
  useBoardConnection,
  useBoardReadiness,
} from './realtime/useBoardConnection'
import { useSceneSync } from './realtime/useSceneSync'
import { AccessRefused } from './sharing/AccessRefused'
import { isObjectOnThisBoard, objectLink } from './sharing/objectLinks'
import { ShareButton } from './sharing/ShareButton'
import { ViewOnlyBadge } from './sharing/ViewOnlyBadge'
import { Sidebar } from './sidebar/Sidebar'
import { useCanvasDropHandlers } from './sidebar/useCanvasDrop'
import { focusBoard } from './toolbar/excalidrawAdapter'
import { FloatingToolbar } from './toolbar/FloatingToolbar'

function BoardCanvas() {
  const connection = useBoardConnection()
  const catchUp = useBoardCatchUp()
  // Editing waits until the room's board is on screen, so edits can't be
  // made against a blank or stale board and then lost. Viewers never can.
  const readiness = useBoardReadiness()
  const access = useBoardAccess()
  const canEdit = readiness === 'ready' && access?.level === 'edit'
  const refused = readiness === 'refused'
  const [excalidrawApi, setExcalidrawApi] =
    useState<ExcalidrawImperativeAPI | null>(null)
  const [identity, setIdentity] = useState(loadIdentity)
  const [isReturningVisitor] = useState(identity !== null)
  const [componentsOpen, setComponentsOpen] = useState(true)
  const componentsButtonRef = useRef<HTMLButtonElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const focusCanvas = useCallback(() => {
    focusBoard(canvasRef.current)
  }, [])
  useEffect(() => {
    // Returning visitors skip the name prompt, which otherwise hands off focus.
    // Leave focus alone if they have already moved it somewhere.
    if (
      excalidrawApi &&
      isReturningVisitor &&
      document.activeElement === document.body
    ) {
      focusCanvas()
    }
  }, [excalidrawApi, focusCanvas, isReturningVisitor])
  useEffect(() => {
    // Actions such as Clear canvas restore Excalidraw's opaque default.
    return excalidrawApi?.onChange((_, { viewBackgroundColor }) => {
      if (viewBackgroundColor === 'transparent') return
      excalidrawApi.updateScene({
        appState: { viewBackgroundColor: 'transparent' },
        captureUpdate: CaptureUpdateAction.NEVER,
      })
    })
  }, [excalidrawApi])
  const toggleComponents = () => {
    setComponentsOpen((open) => !open)
  }
  const handleSceneChange = useSceneSync(connection, catchUp, excalidrawApi)
  const { onDragOver, onDrop, onDropCapture } = useCanvasDropHandlers(
    excalidrawApi,
    canEdit,
  )
  const panel = useComponentPanel(excalidrawApi, canEdit)
  const { participants, onPointerUpdate } = usePresence(
    identity,
    connection ?? undefined,
    excalidrawApi,
  )

  // Object links carry no key, so following one would reload the page without
  // access. Scroll to the object instead.
  const openLink: ExcalidrawProps['onLinkOpen'] = (element, event) => {
    if (!element.link || !isObjectOnThisBoard(element.link)) return
    event.preventDefault()
    excalidrawApi?.scrollToContent(element.link, { animate: true })
  }

  const closeComponents = () => {
    setComponentsOpen(false)
    componentsButtonRef.current?.focus()
  }

  return (
    <BoardLayout
      topBar={
        <TopBar
          boardId={getBoardId(window.location.search)}
          componentsOpen={componentsOpen}
          onToggleComponents={toggleComponents}
          componentsButtonRef={componentsButtonRef}
          actions={<ShareButton />}
          status={
            <>
              <ConnectionStatus />
              {access?.level === 'view' && <ViewOnlyBadge />}
            </>
          }
          participants={
            identity ? (
              <ParticipantAvatars
                identity={identity}
                participants={participants}
              />
            ) : null
          }
        />
      }
      leftPanel={
        <Sidebar
          excalidrawAPI={excalidrawApi}
          disabled={!canEdit}
          onClose={closeComponents}
        />
      }
      leftPanelOpen={componentsOpen}
      rightPanel={
        panel.selection && (
          <PropertyPanel
            elementId={panel.selection.element.id}
            data={panel.selection.data}
            errors={panel.errors}
            disabled={!canEdit}
            onChange={panel.save}
          />
        )
      }
      rightPanelOpen={panel.selection !== null}
    >
      <div
        ref={canvasRef}
        className="board-canvas relative h-full w-full"
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDropCapture={onDropCapture}
      >
        <Excalidraw
          excalidrawAPI={setExcalidrawApi}
          onPointerUpdate={onPointerUpdate}
          theme={DEFAULT_THEME}
          viewModeEnabled={!canEdit}
          generateLinkForSelection={objectLink}
          onLinkOpen={openLink}
          onChange={(elements, appState) => {
            handleSceneChange(elements)
            panel.onSceneChange(elements, appState)
          }}
          initialData={{
            appState: {
              viewBackgroundColor: 'transparent',
              exportBackground: false,
            },
          }}
          UIOptions={{ canvasActions: { changeViewBackgroundColor: false } }}
        />
        <FloatingToolbar
          api={excalidrawApi}
          componentsOpen={componentsOpen}
          onToggleComponents={toggleComponents}
          readOnly={!canEdit}
        />
        <ComponentCards
          api={excalidrawApi}
          canvasRef={canvasRef}
          editable={canEdit}
        />
        {refused && <AccessRefused />}
      </div>
      {!identity && !refused && (
        <NameDialog
          onClosed={focusCanvas}
          onSubmit={(next) => {
            saveIdentity(next)
            setIdentity(next)
          }}
        />
      )}
    </BoardLayout>
  )
}

function App() {
  return (
    <BoardConnectionProvider>
      <BoardCanvas />
    </BoardConnectionProvider>
  )
}

export default App
