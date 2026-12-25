// @vitest-environment jsdom
import { Avatar } from '@dicebear/core/lite'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ParticipantAvatars } from './ParticipantAvatars'
import type { Participant } from './presence'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const participant = (name: string, color: string): Participant => ({
  name,
  color,
  cursor: { x: 10, y: 20, lastSeen: 1 },
})

function face(label: string) {
  return within(screen.getByLabelText(label)).getByAltText<HTMLImageElement>('')
}

describe('ParticipantAvatars', () => {
  it('shows participants as a labelled horizontal avatar list', () => {
    const participants = new Map<string, Participant>([
      ['remote-a', participant('Ada Vale', '#e03131')],
    ])

    render(
      <ParticipantAvatars
        identity={{ name: 'Anson Chan', color: '#2f9e44' }}
        participants={participants}
      />,
    )

    expect(
      screen.getByRole('list', { name: 'Board participants, 2 present' }),
    ).toBeDefined()
    expect(screen.getByLabelText('Anson Chan (you)')).toBeDefined()
    expect(screen.getByLabelText('Ada Vale')).toBeDefined()
    expect(screen.getByLabelText('Anson Chan (you)').className).toContain(
      'bg-surface-selected',
    )
    expect(
      screen.getByLabelText('Anson Chan (you)').style.backgroundColor,
    ).toBe('rgb(47, 158, 68)')
    expect(screen.getByLabelText('Ada Vale').style.backgroundColor).toBe(
      'rgb(224, 49, 49)',
    )
    expect(face('Anson Chan (you)').src).toMatch(/^data:image\/svg\+xml/)
    expect(face('Ada Vale').src).toMatch(/^data:image\/svg\+xml/)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('keeps the same face across visits and participant roles, even with matching initials', () => {
    const ada = participant('Ada Vale', '#ffa8a8')
    const ali = participant('Ali Vega', '#ffa8a8')
    const board = render(
      <ParticipantAvatars
        identity={ada}
        participants={new Map([['a', ali]])}
      />,
    )
    const first = face('Ada Vale (you)').src
    expect(face('Ali Vega').src).not.toBe(first)
    board.unmount()

    render(
      <ParticipantAvatars
        identity={ali}
        participants={new Map([['b', ada]])}
      />,
    )
    expect(face('Ada Vale').src).toBe(first)
  })

  it.each(['generation', 'loading'])(
    'falls back to a decorative user icon on %s failure',
    (failure) => {
      if (failure === 'generation') {
        vi.spyOn(Avatar.prototype, 'toDataUri').mockImplementationOnce(() => {
          throw new Error('Could not render avatar')
        })
      }
      render(
        <ParticipantAvatars
          identity={{ name: 'Ada', color: '#ffa8a8' }}
          participants={new Map()}
        />,
      )
      if (failure === 'loading') fireEvent.error(face('Ada (you)'))

      const item = screen.getByLabelText('Ada (you)')
      expect(item.querySelector('img')).toBeNull()
      expect(item.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
        'true',
      )
    },
  )

  it('shows two avatars and +2 when four people are present', () => {
    const participants = new Map<string, Participant>([
      ['a', participant('Ada Vale', '#e03131')],
      ['b', participant('Jenny Kim', '#74c0fc')],
      ['c', participant('Grace Hopper', '#f08c00')],
    ])

    render(
      <ParticipantAvatars
        identity={{ name: 'Anson Chan', color: '#2f9e44' }}
        participants={participants}
      />,
    )

    expect(
      screen.getByRole('list', { name: 'Board participants, 4 present' }),
    ).toBeDefined()
    expect(screen.getByLabelText('Anson Chan (you)')).toBeDefined()
    expect(screen.getByLabelText('Ada Vale')).toBeDefined()
    expect(screen.getAllByAltText('')).toHaveLength(2)
    expect(screen.getByText('+2')).toBeDefined()
    expect(screen.getByLabelText('2 additional participants')).toBeDefined()
    expect(screen.queryByLabelText('Jenny Kim')).toBeNull()
    expect(screen.queryByLabelText('Grace Hopper')).toBeNull()
  })
})
