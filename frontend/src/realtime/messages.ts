import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'

// Browser -> Server
export type ClientMessage =
  | { type: 'change'; elements: readonly OrderedExcalidrawElement[] }
  | { type: 'cursor'; x: number; y: number; name: string; color: string }

// Server -> Browser
// The server adds `from` to every change and cursor it passes on.
export type ServerMessage =
  | { type: 'welcome'; clientId: string }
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
  | {
      type: 'error'
      code: string
      message: string
      elementId?: string
      batchId?: string
    }

export type ServerMessageType = ServerMessage['type']

// The server's documented error codes (see docs/protocol.md). `code` on a
// parsed ServerMessage stays a plain `string` so an unrecognized future code
// is still delivered rather than dropped; this is just a typed set for UI
// code to switch on.
export const KNOWN_ERROR_CODES = [
  'invalid_message',
  'message_too_large',
  'invalid_element',
  'conflict',
  'persistence_unavailable',
  'board_full',
] as const

export type KnownErrorCode = (typeof KNOWN_ERROR_CODES)[number]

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
      if (typeof data.clientId !== 'string') return null
      return { type: 'welcome', clientId: data.clientId }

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

    case 'error': {
      if (typeof data.code !== 'string' || typeof data.message !== 'string') {
        return null
      }
      if (data.elementId !== undefined && typeof data.elementId !== 'string') {
        return null
      }
      if (data.batchId !== undefined && typeof data.batchId !== 'string') {
        return null
      }
      return {
        type: 'error',
        code: data.code,
        message: data.message,
        ...(typeof data.elementId === 'string'
          ? { elementId: data.elementId }
          : {}),
        ...(typeof data.batchId === 'string' ? { batchId: data.batchId } : {}),
      }
    }

    default:
      return null // unknown or missing type
  }
}
