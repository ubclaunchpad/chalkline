import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from '@excalidraw/excalidraw/types'
import { createCursorGlide } from './cursorGlide'
import type { Identity } from './identity'
import { startPresence, toCollaborators } from './presence'
import type { Participant, PresenceConnection } from './presence'

export function usePresence(
  identity: Identity | null,
  connection: PresenceConnection | undefined,
  api: ExcalidrawImperativeAPI | null,
) {
  const [participants, setParticipants] = useState<
    ReadonlyMap<string, Participant>
  >(new Map())
  const session = useRef<ReturnType<typeof startPresence> | null>(null)
  const identityRef = useRef(identity)

  useEffect(() => {
    identityRef.current = identity
    session.current?.setIdentity(identity)
  }, [identity])

  useEffect(() => {
    if (!connection || !api) return
    let latest: ReadonlyMap<string, Participant> = new Map()
    const glide = createCursorGlide((drawn) => {
      api.updateScene({ collaborators: toCollaborators(latest, drawn) })
    })
    const active = startPresence(connection, identityRef.current, (next) => {
      latest = next
      setParticipants(next)
      const targets = new Map<string, { x: number; y: number }>()
      for (const [clientId, participant] of next) {
        if (participant.cursor) targets.set(clientId, participant.cursor)
      }
      glide.update(targets)
    })
    session.current = active
    return () => {
      session.current = null
      active.dispose()
      glide.dispose()
      api.updateScene({ collaborators: new Map() })
    }
  }, [api, connection])

  const onPointerUpdate = useCallback<
    NonNullable<ExcalidrawProps['onPointerUpdate']>
  >(({ pointer }) => {
    session.current?.pointer(pointer)
  }, [])
  return {
    participants,
    onPointerUpdate,
  }
}
