import { getBoardId } from '../realtime/useBoardConnection'

// The search parameter Excalidraw uses to link to an object on the board.
const OBJECT_PARAM = 'element'

/**
 * Builds the link Excalidraw copies for an object. Excalidraw's own version uses
 * the whole page address. Pasted onto a shape, that would send the edit key to
 * every viewer, so this one leaves out everything after `#`.
 */
export function objectLink(id: string): string {
  const url = new URL(window.location.href)
  url.hash = ''
  url.searchParams.set(OBJECT_PARAM, id)
  return url.toString()
}

/** Whether `link` points to an object on the board that is open now. */
export function isObjectOnThisBoard(link: string): boolean {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return false
  }
  const { origin, pathname, search } = window.location
  return (
    url.origin === origin &&
    url.pathname === pathname &&
    url.searchParams.has(OBJECT_PARAM) &&
    getBoardId(url.search) === getBoardId(search)
  )
}
