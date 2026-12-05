// @vitest-environment jsdom
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZoomControls, type ZoomApi } from './ZoomControls'
import { DEFAULT_ZOOM, MAX_ZOOM, MIN_ZOOM } from './zoom'

vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { NEVER: 'NEVER' },
}))

afterEach(cleanup)

const element = (isDeleted: boolean) =>
  ({ id: 'a', isDeleted }) as unknown as OrderedExcalidrawElement

const fakeApi = ({
  zoom = 1,
  elements = [] as OrderedExcalidrawElement[],
} = {}) => {
  const api = {
    getAppState: () => ({
      scrollX: 0,
      scrollY: 0,
      width: 800,
      height: 600,
      zoom: { value: zoom },
    }),
    getSceneElementsIncludingDeleted: () => elements,
    scrollToContent: vi.fn(),
    updateScene: vi.fn(),
  }
  return api
}

const renderControls = (api: ReturnType<typeof fakeApi>, zoom = 1) =>
  render(<ZoomControls api={api as unknown as ZoomApi} zoom={zoom} />)

const appStateSent = (api: ReturnType<typeof fakeApi>) =>
  (api.updateScene.mock.calls[0]?.[0] as { appState: unknown }).appState

describe('ZoomControls', () => {
  it('shows the zoom level and labels every button', () => {
    renderControls(fakeApi(), 1.3)

    expect(screen.getByRole('toolbar', { name: 'Zoom' })).toBeDefined()
    expect(screen.getByText('130%')).toBeDefined()
    for (const name of ['Zoom out', 'Zoom in', 'Fit to screen']) {
      const button = screen.getByRole('button', { name })
      expect(button.getAttribute('aria-keyshortcuts')).toBeTruthy()
      expect(button.getAttribute('aria-describedby')).toBeTruthy()
    }
  })

  it('does not advertise a shortcut on the reset button', () => {
    // Excalidraw's Ctrl/Cmd 0 resets to 100%, not to the board's default.
    renderControls(fakeApi(), 1.3)
    const reset = screen.getByRole('button', {
      name: 'Zoom 130%, reset to 80%',
    })

    expect(reset.getAttribute('aria-keyshortcuts')).toBeNull()
    expect(reset.textContent).not.toContain('0)')
  })

  it('zooms in one step around the centre without an undo entry', () => {
    const api = fakeApi()
    renderControls(api)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))

    expect(api.updateScene).toHaveBeenCalledTimes(1)
    const sent = appStateSent(api) as {
      scrollX: number
      zoom: { value: number }
    }
    expect(sent.zoom.value).toBe(1.1)
    // The scene point at the centre (400, 300) stays under the centre.
    expect(400 / 1.1 - sent.scrollX).toBeCloseTo(400)
    expect(api.updateScene.mock.calls[0]?.[0]).toMatchObject({
      captureUpdate: 'NEVER',
    })
  })

  it('zooms out one step', () => {
    const api = fakeApi()
    renderControls(api)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))

    expect(appStateSent(api)).toMatchObject({ zoom: { value: 0.9 } })
  })

  it('resets to the default zoom from the zoom level', () => {
    const api = fakeApi({ zoom: 2.5 })
    renderControls(api, 2.5)

    fireEvent.click(
      screen.getByRole('button', { name: 'Zoom 250%, reset to 80%' }),
    )

    expect(appStateSent(api)).toMatchObject({ zoom: { value: DEFAULT_ZOOM } })
  })

  it('disables zoom out at the minimum and zoom in at the maximum', () => {
    const { rerender } = renderControls(fakeApi(), MIN_ZOOM)
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' })
        .disabled,
    ).toBe(true)

    rerender(<ZoomControls api={null} zoom={MAX_ZOOM} />)
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom in' })
        .disabled,
    ).toBe(true)
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' })
        .disabled,
    ).toBe(false)
  })

  it('fits the board content to the screen', () => {
    const api = fakeApi({ elements: [element(false)] })
    renderControls(api)

    fireEvent.click(screen.getByRole('button', { name: 'Fit to screen' }))

    expect(api.scrollToContent).toHaveBeenCalledWith(undefined, {
      fitToContent: true,
      animate: true,
    })
    expect(api.updateScene).not.toHaveBeenCalled()
  })

  it('returns an empty board to its starting view on fit', () => {
    const api = fakeApi({ zoom: 3, elements: [element(true)] })
    renderControls(api, 3)

    fireEvent.click(screen.getByRole('button', { name: 'Fit to screen' }))

    expect(api.scrollToContent).not.toHaveBeenCalled()
    expect(appStateSent(api)).toEqual({
      scrollX: 0,
      scrollY: 0,
      zoom: { value: DEFAULT_ZOOM },
    })
  })

  it('hands focus back to the board after a pointer click only', () => {
    const { container } = render(
      <div>
        <div className="excalidraw-container" tabIndex={-1} />
        <ZoomControls api={fakeApi() as unknown as ZoomApi} zoom={1} />
      </div>,
    )
    const board = container.querySelector<HTMLElement>('.excalidraw-container')
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' })

    zoomIn.focus()
    fireEvent.click(zoomIn, { detail: 0 })
    expect(document.activeElement).toBe(zoomIn)

    fireEvent.click(zoomIn, { detail: 1 })
    expect(document.activeElement).toBe(board)
  })

  it('does nothing before the editor loads', () => {
    render(<ZoomControls api={null} zoom={1} />)

    for (const name of ['Zoom in', 'Fit to screen']) {
      expect(() => {
        fireEvent.click(screen.getByRole('button', { name }))
      }).not.toThrow()
    }
  })
})
