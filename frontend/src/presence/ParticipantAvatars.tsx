import { Avatar, Style } from '@dicebear/core/lite'
import lineFace from '@dicebear/styles/line-face.json'
import { IconUser } from '@tabler/icons-react'
import { useState } from 'react'
import { ChalklineIcon } from '../design/Icon'
import type { Identity } from './identity'
import type { Participant } from './presence'

// Match the product mock: show two people, then summarize everyone else.
const MAX_VISIBLE_PARTICIPANTS = 2

const faceStyle = new Style(lineFace)

function ParticipantFace({ name }: { name: string }) {
  const [src, setSrc] = useState(() => {
    try {
      // Leave the participant's cursor colour visible behind the face.
      return new Avatar(faceStyle, {
        seed: name,
        backgroundColor: [],
      }).toDataUri()
    } catch {
      return null
    }
  })

  return src ? (
    <img
      alt=""
      src={src}
      className="size-full"
      onError={() => {
        setSrc(null)
      }}
    />
  ) : (
    <ChalklineIcon icon={IconUser} size={20} className="text-blue-darker" />
  )
}

export function ParticipantAvatars({
  identity,
  participants,
}: {
  identity: Identity
  participants: ReadonlyMap<string, Participant>
}) {
  const people = [
    {
      id: 'self',
      name: identity.name,
      accessibleName: `${identity.name} (you)`,
      color: identity.color,
    },
    ...[...participants]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([id, participant]) => ({
        id,
        name: participant.name,
        accessibleName: participant.name,
        color: participant.color,
      })),
  ]
  const visible = people.slice(0, MAX_VISIBLE_PARTICIPANTS)
  const overflow = people.length - visible.length

  return (
    <ul
      aria-label={`Board participants, ${String(people.length)} present`}
      className="flex shrink-0 items-center pl-1"
    >
      {visible.map((person, index) => (
        <li
          key={person.id}
          aria-label={person.accessibleName}
          title={person.accessibleName}
          className="flex size-8 items-center justify-center rounded-full border-2 border-bg bg-surface-selected shadow-sm"
          style={{
            backgroundColor: person.color,
            marginLeft: index === 0 ? 0 : '-0.375rem',
            zIndex: visible.length - index,
          }}
        >
          <ParticipantFace key={person.name} name={person.name} />
        </li>
      ))}
      {overflow > 0 && (
        <li
          aria-label={`${String(overflow)} additional participants`}
          title={`${String(overflow)} additional participants`}
          className="-ml-1.5 flex size-8 items-center justify-center rounded-full border-2 border-bg bg-surface-raised text-xs font-extrabold text-ink-muted shadow-sm"
        >
          <span aria-hidden="true">+{overflow}</span>
        </li>
      )}
    </ul>
  )
}
