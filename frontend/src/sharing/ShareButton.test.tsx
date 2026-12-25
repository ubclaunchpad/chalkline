// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BoardConnectionProvider } from '../realtime/BoardConnectionProvider'
import { FakeWebSocket } from '../realtime/fakeWebSocket'
import { ShareButton } from './ShareButton'

const EDIT_KEY = 'E'.repeat(43)
const VIEW_KEY = 'I'.repeat(43)
const BOARD = `${window.location.origin}/?board=team`

const writeText = vi.fn<(text: string) => Promise<void>>()

function socket(): FakeWebSocket {
  const connection = FakeWebSocket.instances.at(-1)
  if (!connection) throw new Error('no socket was opened')
  return connection
}

function renderButton(address = '/?board=team') {
  window.history.replaceState(null, '', address)
  render(
    <BoardConnectionProvider>
      <ShareButton />
    </BoardConnectionProvider>,
  )
  act(() => {
    socket().serverOpens()
  })
}

function serverWelcomes(access: 'edit' | 'view', viewKey?: string) {
  act(() => {
    socket().serverSends({
      type: 'welcome',
      clientId: 'c_me',
      access,
      ...(viewKey === undefined ? {} : { viewKey }),
    })
  })
}

const shareButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Share board' })

const link = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(label, { selector: 'input' }).value

async function copy(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
    await Promise.resolve()
  })
}

function openAsEditor() {
  renderButton(`/?board=team&element=x#key=${EDIT_KEY}`)
  serverWelcomes('edit', VIEW_KEY)
  shareButton().focus()
  fireEvent.click(shareButton())
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  writeText.mockReset().mockResolvedValue()
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('ShareButton', () => {
  it('is disabled until the server says what this page may do', () => {
    renderButton()
    expect(shareButton().disabled).toBe(true)

    serverWelcomes('edit', VIEW_KEY)
    expect(shareButton().disabled).toBe(false)
  })

  it('is hidden after a refusal', () => {
    renderButton()
    act(() => {
      socket().serverRefuses()
    })
    expect(screen.queryByRole('button', { name: 'Share board' })).toBeNull()
  })

  it('gives an editor both links and warns them to save the edit link', () => {
    openAsEditor()

    expect(link('Edit link')).toBe(`${BOARD}#key=${EDIT_KEY}`)
    expect(link('View-only link')).toBe(`${BOARD}#key=${VIEW_KEY}`)
    expect(screen.getByText(/can't be recovered or reset/)).toBeDefined()
  })

  it('gives a viewer only the view link, even with an edit key saved', () => {
    localStorage.setItem('chalkline.boardKey.team', EDIT_KEY)
    renderButton(`/?board=team#key=${VIEW_KEY}`)
    serverWelcomes('view')
    fireEvent.click(shareButton())

    expect(screen.getByText('You can view this board.')).toBeDefined()
    expect(link('View-only link')).toBe(`${BOARD}#key=${VIEW_KEY}`)
    expect(screen.queryByLabelText('Edit link')).toBeNull()
    expect(document.body.innerHTML).not.toContain(EDIT_KEY)
  })

  it('says anyone can edit a board without keys', () => {
    renderButton()
    serverWelcomes('edit')
    fireEvent.click(shareButton())

    expect(
      screen.getByText(/Anyone with this board's link can edit/),
    ).toBeDefined()
    expect(link('Board link')).toBe(BOARD)
    expect(screen.queryByLabelText('View-only link')).toBeNull()
  })

  it.each([
    ['Copy edit link', EDIT_KEY],
    ['Copy view-only link', VIEW_KEY],
  ])('%s copies that link and says so for a moment', async (name, key) => {
    openAsEditor()
    vi.useFakeTimers()

    await copy(name)
    expect(writeText.mock.calls).toEqual([[`${BOARD}#key=${key}`]])
    expect(screen.getByRole('button', { name }).textContent).toBe('Copied')

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(screen.getByRole('button', { name }).textContent).toBe('Copy')
  })

  it.each([
    ['is refused', { writeText: () => Promise.reject(new Error('denied')) }],
    ['is unavailable', undefined],
  ])('selects the link when copying %s', async (_, clipboard) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: clipboard,
    })
    openAsEditor()

    await copy('Copy view-only link')

    expect(screen.getByText(/Couldn't copy the link/)).toBeDefined()
    const input = screen.getByLabelText<HTMLInputElement>('View-only link', {
      selector: 'input',
    })
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(input.value.length)
  })

  it('keeps key presses in the dialog away from the board', () => {
    openAsEditor()
    const onKeyDown = vi.fn()
    document.addEventListener('keydown', onKeyDown)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), {
      key: 'Delete',
    })
    document.removeEventListener('keydown', onKeyDown)
    expect(onKeyDown).not.toHaveBeenCalled()
  })

  it.each([
    [
      'Close',
      () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
    ],
    [
      'Escape',
      () => fireEvent(screen.getByRole('dialog'), new Event('cancel')),
    ],
  ])('closes with %s and returns focus to the button', (_, close) => {
    openAsEditor()
    // A real modal dialog moves focus inside itself.
    screen.getByRole('button', { name: 'Close' }).focus()
    close()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(shareButton())
  })
})
