// The data a comment carries in its element's customData, and the only code
// that checks it. Each message is its own element, so two replies sent at the
// same moment never overwrite each other. The data comes from other browsers
// and the server does not look inside elements, so every field is checked.

/** Counted in UTF-16 units, as a text box's maxLength counts them. */
export const MAX_MESSAGE_LENGTH = 1000

/**
 * The highest order a message can have. Without a cap, one faulty browser
 * could send a number so large that later messages can no longer count past it.
 */
export const MAX_ORDER = 1_000_000

/** What a thread is attached to: a component, or a point on the board. */
export type CommentTarget = { elementId: string } | { x: number; y: number }

interface Message {
  v: 1
  annotation: 'comment'
  author: string
  text: string
  /** Milliseconds, for display and for sorting threads, never messages. */
  sentAt: number
  /** The message's place in its thread, counting from 1. */
  order: number
}

/** The first message of a thread. Its element's id is the thread's id. */
export interface ThreadData extends Message {
  kind: 'thread'
  target: CommentTarget
  /** How many messages the resolver's window held, or null while open. */
  resolved: { messagesSeen: number } | null
}

export interface ReplyData extends Message {
  kind: 'reply'
  threadId: string
}

export type CommentData = ThreadData | ReplyData

/** The field of an element these helpers read. */
interface WithCustomData {
  customData?: unknown
}

/**
 * True for anything marked as a comment, even if its data is damaged or from
 * a newer version. This decides what is kept away from Excalidraw;
 * `readComment` decides what is shown.
 */
export function hasCommentAnnotation(element: WithCustomData): boolean {
  return (
    isObject(element.customData) && element.customData.annotation === 'comment'
  )
}

/**
 * The checked data of a comment, or null if it cannot be shown. Comment
 * elements are always marked deleted, so `isDeleted` says nothing here.
 */
export function readComment(element: WithCustomData): CommentData | null {
  const data = element.customData
  if (!isObject(data) || data.v !== 1 || data.annotation !== 'comment') {
    return null
  }

  const { author, text, sentAt, order } = data
  if (
    typeof author !== 'string' ||
    typeof text !== 'string' ||
    !isFiniteNumber(sentAt) ||
    !isWholeNumber(order) ||
    order < 1 ||
    order > MAX_ORDER
  ) {
    return null
  }
  const message: Message = {
    v: 1,
    annotation: 'comment',
    author,
    text,
    sentAt,
    order,
  }

  if (data.kind === 'thread') {
    const target = readTarget(data.target)
    const resolved = readResolved(data.resolved)
    return target === null || resolved === undefined
      ? null
      : { ...message, kind: 'thread', target, resolved }
  }
  if (data.kind === 'reply' && isId(data.threadId)) {
    return { ...message, kind: 'reply', threadId: data.threadId }
  }
  return null
}

function readTarget(value: unknown): CommentTarget | null {
  if (!isObject(value)) {
    return null
  }
  const { elementId, x, y } = value
  if (isId(elementId)) {
    return { elementId }
  }
  return isFiniteNumber(x) && isFiniteNumber(y) ? { x, y } : null
}

// Undefined means the value is invalid, because null is a valid value here.
function readResolved(value: unknown): ThreadData['resolved'] | undefined {
  if (value === null) {
    return null
  }
  return isObject(value) &&
    isWholeNumber(value.messagesSeen) &&
    value.messagesSeen >= 1
    ? { messagesSeen: value.messagesSeen }
    : undefined
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

function isFiniteNumber(value: unknown): value is number {
  return Number.isFinite(value)
}

function isWholeNumber(value: unknown): value is number {
  return Number.isSafeInteger(value)
}
