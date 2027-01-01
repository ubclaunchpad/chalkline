import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'

// Browser -> Server, always first on a connection. `key` comes from a link.
// `claim` is this browser's own edit key, and creates the board if it is new.
export type HelloMessage =
  { type: 'hello'; key: string } | { type: 'hello'; claim: string }

// Browser -> Server, after `hello`
export type ClientMessage =
  | { type: 'change'; elements: readonly OrderedExcalidrawElement[] }
  | { type: 'cursor'; x: number; y: number; name: string; color: string }

// Server -> Browser
// The server adds `from` to every change and cursor it passes on.
export type ServerMessage =
  // `viewKey` is sent only to editors of a board that has keys.
  | {
      type: 'welcome'
      clientId: string
      access: 'edit' | 'view'
      viewKey?: string
    }
  // The room's whole board, sent once per connection after `welcome`.
  // Deleted elements are included with `isDeleted: true`.
  | { type: 'snapshot'; elements: readonly OrderedExcalidrawElement[] }
  | {
      type: 'change'
      from: string
      elements: readonly OrderedExcalidrawElement[]
    }
  | {
      type: 'cursor'
      from: string
      x: number
      y: number
      name: string
      color: string
    }
  | { type: 'leave'; clientId: string }
  // Everyone connected to the room, including you. Order has no meaning.
  | { type: 'participants'; clientIds: readonly string[] }
  | { type: 'error'; message: string }

export type ServerMessageType = ServerMessage['type']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export function parseServerMessage(text: string): ServerMessage | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null // not valid JSON
  }
  if (!isRecord(data)) return null // e.g. "42", "null", "[]"

  switch (data.type) {
    case 'welcome':
      if (
        typeof data.clientId !== 'string' ||
        (data.access !== 'edit' && data.access !== 'view')
      ) {
        return null
      }
      return {
        type: 'welcome',
        clientId: data.clientId,
        access: data.access,
        ...(typeof data.viewKey === 'string' && { viewKey: data.viewKey }),
      }

    case 'snapshot':
      // Like change, we check the array and trust the server for its contents.
      if (!Array.isArray(data.elements)) return null
      return {
        type: 'snapshot',
        elements: data.elements as readonly OrderedExcalidrawElement[],
      }

    case 'change':
      if (typeof data.from !== 'string' || !Array.isArray(data.elements)) {
        return null
      }
      // We check it's an array but trust the server for the element contents.
      return {
        type: 'change',
        from: data.from,
        elements: data.elements as readonly OrderedExcalidrawElement[],
      }

    case 'cursor':
      if (
        typeof data.from !== 'string' ||
        typeof data.x !== 'number' ||
        typeof data.y !== 'number' ||
        typeof data.name !== 'string' ||
        typeof data.color !== 'string'
      ) {
        return null
      }
      return {
        type: 'cursor',
        from: data.from,
        x: data.x,
        y: data.y,
        name: data.name,
        color: data.color,
      }

    case 'leave':
      if (typeof data.clientId !== 'string') return null
      return { type: 'leave', clientId: data.clientId }

    case 'participants':
      // The server always includes the recipient and lists each client once.
      if (
        !isStringArray(data.clientIds) ||
        data.clientIds.length === 0 ||
        new Set(data.clientIds).size !== data.clientIds.length
      ) {
        return null
      }
      return { type: 'participants', clientIds: data.clientIds }

    case 'error':
      if (typeof data.message !== 'string') return null
      return { type: 'error', message: data.message }

    default:
      return null // unknown or missing type
  }
}
