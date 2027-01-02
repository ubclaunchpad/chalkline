// Groups comment messages into threads. The pins, the list and the button's
// count all use this one result, so they always agree. The functions are pure:
// threads are rebuilt from the comments and the scene, never stored.

import { validateComponent } from '../catalog/validate.ts'
import {
  readComment,
  type CommentData,
  type CommentTarget,
  type ThreadData,
} from './commentData.ts'

export type ThreadMessage = CommentData & { id: string }

export interface Thread {
  /** The id of the first message's element. */
  id: string
  target: CommentTarget
  /** In order, starting with the message that opened the thread. */
  messages: ThreadMessage[]
  resolved: boolean
  /** A reply arrived that the person who resolved the thread had not seen. */
  hasLateReply: boolean
  place: 'component' | 'board' | 'deletedComponent'
  /** The component's name, or null if it has none or is not in the scene. */
  targetName: string | null
}

interface CommentElement {
  id: string
  customData?: unknown
}

interface SceneElement extends CommentElement {
  isDeleted: boolean
}

// Plain comparison rather than localeCompare, so every browser agrees.
const compareIds = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

// By order and not by time: computers' clocks can disagree, which could put a
// reply above its question.
const compareMessages = (left: ThreadMessage, right: ThreadMessage): number =>
  left.order - right.order || compareIds(left.id, right.id)

const lastSentAt = (thread: Thread): number =>
  thread.messages[thread.messages.length - 1].sentAt

/**
 * Every thread, the most recently active first. `sceneElements` must include
 * deleted elements, so a thread can still name a deleted component.
 */
export function threadsOf(
  comments: readonly CommentElement[],
  sceneElements: readonly SceneElement[],
): Thread[] {
  const firstMessages: (ThreadData & { id: string })[] = []
  const repliesByThread = new Map<string, ThreadMessage[]>()
  for (const element of comments) {
    const data = readComment(element)
    if (data?.kind === 'thread') {
      firstMessages.push({ ...data, id: element.id })
    } else if (data?.kind === 'reply') {
      const replies = repliesByThread.get(data.threadId) ?? []
      replies.push({ ...data, id: element.id })
      repliesByThread.set(data.threadId, replies)
    }
  }

  const scene = new Map(sceneElements.map((element) => [element.id, element]))
  // Replies whose first message is missing are never looked up, so they stay
  // hidden until it arrives.
  return firstMessages
    .map((first): Thread => {
      const replies = repliesByThread.get(first.id) ?? []
      const messages = [first, ...replies.sort(compareMessages)]
      return {
        id: first.id,
        target: first.target,
        messages,
        resolved: first.resolved !== null,
        hasLateReply:
          first.resolved !== null &&
          messages.length > first.resolved.messagesSeen,
        ...placeOf(first.target, scene),
      }
    })
    .sort(
      (left, right) =>
        lastSentAt(right) - lastSentAt(left) || compareIds(left.id, right.id),
    )
}

function placeOf(
  target: CommentTarget,
  scene: ReadonlyMap<string, SceneElement>,
): Pick<Thread, 'place' | 'targetName'> {
  if (!('elementId' in target)) {
    return { place: 'board', targetName: null }
  }
  const element = scene.get(target.elementId)
  const component = validateComponent(element?.customData)
  return {
    place:
      element === undefined || element.isDeleted
        ? 'deletedComponent'
        : 'component',
    targetName: component.ok ? component.data.name : null,
  }
}

/** Unresolved threads that have a pin on the board. */
export function openThreads(threads: readonly Thread[]): Thread[] {
  return threads.filter(
    (thread) => !thread.resolved && thread.place !== 'deletedComponent',
  )
}

/** Unresolved threads whose component is gone, so they have no pin. */
export function threadsOnDeleted(threads: readonly Thread[]): Thread[] {
  return threads.filter(
    (thread) => !thread.resolved && thread.place === 'deletedComponent',
  )
}

export function resolvedThreads(threads: readonly Thread[]): Thread[] {
  return threads.filter((thread) => thread.resolved)
}

/** The number on the Comments button, which matches the visible pins. */
export function openCount(threads: readonly Thread[]): number {
  return openThreads(threads).length
}
