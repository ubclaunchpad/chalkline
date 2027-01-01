// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BoardConnectionProvider } from './BoardConnectionProvider'
import { ConnectionStatus } from './ConnectionStatus'
import { FakeWebSocket } from './fakeWebSocket'
import { useBoardCatchUp } from './useBoardConnection'

// Stands in for the editor's scene sync, which applies the snapshot.
function SceneStandIn() {
  const catchUp = useBoardCatchUp()
  useEffect(
    () =>
      catchUp?.attach({
        applySnapshot: () => undefined,
        applyChange: () => undefined,
      }),
    [catchUp],
  )
  return null
}

function renderStatus() {
  render(
    <>
      <ConnectionStatus />
      <SceneStandIn />
    </>,
    { wrapper: BoardConnectionProvider },
  )
}

// What the server sends on every join: welcome, then the board.
function serverJoins(socket: FakeWebSocket) {
  socket.serverOpens()
  socket.serverSends({ type: 'welcome', clientId: 'c_1', access: 'edit' })
  socket.serverSends({ type: 'snapshot', elements: [] })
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

describe('ConnectionStatus', () => {
  it('shows connecting before the first connection opens', () => {
    renderStatus()

    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Connecting…')
    expect(status.querySelector('[aria-hidden="true"]')?.className).toContain(
      'bg-warning',
    )
    expect(status.textContent).not.toContain('Saved')
  })

  it('shows catching up while the socket is open but the board is not loaded', () => {
    renderStatus()

    act(() => {
      latestSocket().serverOpens()
      latestSocket().serverSends({
        type: 'welcome',
        clientId: 'c_1',
        access: 'edit',
      })
    })

    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Catching up…')
    expect(status.querySelector('[aria-hidden="true"]')?.className).toContain(
      'bg-warning',
    )
  })

  it('shows connected once the board has loaded', () => {
    renderStatus()

    act(() => {
      serverJoins(latestSocket())
    })

    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Connected')
    expect(status.querySelector('[aria-hidden="true"]')?.className).toContain(
      'bg-success',
    )
  })

  it('shows no access when the link is refused', () => {
    renderStatus()

    act(() => {
      latestSocket().serverOpens()
      latestSocket().serverRefuses()
    })

    expect(screen.getByRole('status').textContent).toBe('No access')
  })

  it('shows reconnecting after a drop, then catches up again', () => {
    renderStatus()
    act(() => {
      serverJoins(latestSocket())
    })

    act(() => {
      latestSocket().serverDrops()
    })
    expect(screen.getByRole('status').textContent).toBe('Reconnecting…')
    expect(
      screen.getByRole('status').querySelector('[aria-hidden="true"]')
        ?.className,
    ).toContain('bg-danger')

    // The retry is connecting again, but the label stays "Reconnecting…".
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(screen.getByRole('status').textContent).toBe('Reconnecting…')

    act(() => {
      latestSocket().serverOpens()
    })
    expect(screen.getByRole('status').textContent).toBe('Catching up…')

    act(() => {
      latestSocket().serverSends({ type: 'snapshot', elements: [] })
    })
    expect(screen.getByRole('status').textContent).toBe('Connected')
  })
})
