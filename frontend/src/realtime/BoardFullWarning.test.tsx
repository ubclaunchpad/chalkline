// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BoardConnectionProvider } from './BoardConnectionProvider'
import { BoardFullWarning } from './BoardFullWarning'
import { FakeWebSocket } from './fakeWebSocket'

function renderWarning() {
  render(<BoardFullWarning />, { wrapper: BoardConnectionProvider })
}

function latestSocket(): FakeWebSocket {
  const socket = FakeWebSocket.instances.at(-1)
  if (!socket) throw new Error('no socket was opened')
  return socket
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWebSocket)
  window.history.replaceState(null, '', '/?board=team')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('BoardFullWarning', () => {
  it('renders nothing before any error arrives', () => {
    renderWarning()

    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows a warning when the server sends a board_full error', () => {
    renderWarning()
    act(() => {
      latestSocket().serverOpens()
      latestSocket().serverSends({
        type: 'error',
        code: 'board_full',
        message: 'board is full',
      })
    })

    expect(screen.getByRole('alert')).not.toBeNull()
  })

  it('ignores error codes other than board_full', () => {
    renderWarning()
    act(() => {
      latestSocket().serverOpens()
      latestSocket().serverSends({
        type: 'error',
        code: 'conflict',
        message: 'same version and versionNonce with different content',
      })
    })

    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('dismisses when the close button is clicked', () => {
    renderWarning()
    act(() => {
      latestSocket().serverOpens()
      latestSocket().serverSends({
        type: 'error',
        code: 'board_full',
        message: 'board is full',
      })
    })
    expect(screen.getByRole('alert')).not.toBeNull()

    act(() => {
      screen.getByRole('button', { name: 'Dismiss' }).click()
    })

    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the warning again if board_full arrives after being dismissed', () => {
    renderWarning()
    act(() => {
      latestSocket().serverOpens()
      latestSocket().serverSends({
        type: 'error',
        code: 'board_full',
        message: 'board is full',
      })
    })

    act(() => {
      screen.getByRole('button', { name: 'Dismiss' }).click()
    })
    expect(screen.queryByRole('alert')).toBeNull()

    act(() => {
      latestSocket().serverSends({
        type: 'error',
        code: 'board_full',
        message: 'board is full',
      })
    })

    expect(screen.getByRole('alert')).not.toBeNull()
  })
})
