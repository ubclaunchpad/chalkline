import { describe, expect, it } from 'vitest'
import { MAX_ORDER, type ReplyData, type ThreadData } from './commentData.ts'
import {
  openCount,
  openThreads,
  resolvedThreads,
  threadsOf,
  threadsOnDeleted,
} from './threads.ts'

const first = (id: string, data: Partial<ThreadData> = {}) => ({
  id,
  customData: {
    v: 1,
    annotation: 'comment',
    kind: 'thread',
    target: { elementId: 'users' },
    resolved: null,
    author: 'Kathy',
    text: `first message of ${id}`,
    sentAt: 1_000,
    order: 1,
    ...data,
  },
})

const reply = (
  id: string,
  threadId: string,
  order: number,
  data: Partial<ReplyData> = {},
) => ({
  id,
  customData: {
    v: 1,
    annotation: 'comment',
    kind: 'reply',
    threadId,
    author: 'Tim',
    text: `reply ${id}`,
    sentAt: 1_000 + order,
    order,
    ...data,
  },
})

const users = {
  id: 'users',
  isDeleted: false,
  customData: {
    v: 1,
    kind: 'service',
    name: 'Users service',
    props: { instances: 1, protocol: 'HTTP' },
  },
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id)

describe('threadsOf', () => {
  it('groups each reply under its own thread', () => {
    const threads = threadsOf(
      [
        reply('r1', 'b', 2),
        first('a'),
        first('b'),
        reply('r2', 'a', 2),
        reply('r3', 'b', 3),
      ],
      [users],
    )
    const messages = Object.fromEntries(
      threads.map((thread) => [thread.id, ids(thread.messages)]),
    )
    expect(messages).toEqual({ a: ['a', 'r2'], b: ['b', 'r1', 'r3'] })
  })

  it('keeps two replies sent at the same moment, in one order everywhere', () => {
    const one = reply('r1', 'a', 2)
    const two = reply('r2', 'a', 2)
    const arrivedFirst = threadsOf([first('a'), one, two], [users])
    const arrivedLast = threadsOf([first('a'), two, one], [users])
    expect(ids(arrivedFirst[0].messages)).toEqual(['a', 'r1', 'r2'])
    expect(arrivedLast).toEqual(arrivedFirst)
  })

  it('orders messages by order, not by clock or id', () => {
    const [thread] = threadsOf(
      [
        reply('r1', 'a', 3, { sentAt: 1 }),
        reply('r2', 'a', 2, { sentAt: 9_000 }),
        first('a', { sentAt: 5_000 }),
      ],
      [users],
    )
    expect(ids(thread.messages)).toEqual(['a', 'r2', 'r1'])
  })

  it('always starts with the message that opened the thread', () => {
    const [thread] = threadsOf(
      [reply('a-reply', 'z', 1), first('z', { order: 5 })],
      [users],
    )
    expect(ids(thread.messages)).toEqual(['z', 'a-reply'])
  })

  it('still shows replies once a thread reaches the highest order', () => {
    const [thread] = threadsOf(
      [first('a'), reply('r2', 'a', MAX_ORDER), reply('r1', 'a', MAX_ORDER)],
      [users],
    )
    expect(ids(thread.messages)).toEqual(['a', 'r1', 'r2'])
  })

  it('hides a reply until its first message arrives', () => {
    const orphan = reply('r1', 'a', 2)
    expect(threadsOf([orphan], [users])).toEqual([])
    const [thread] = threadsOf([orphan, first('a')], [users])
    expect(ids(thread.messages)).toEqual(['a', 'r1'])
  })

  it('hides a reply that names another reply as its thread', () => {
    const threads = threadsOf(
      [first('a'), reply('r1', 'a', 2), reply('r2', 'r1', 3)],
      [users],
    )
    expect(threads.map((thread) => ids(thread.messages))).toEqual([['a', 'r1']])
  })

  it('leaves out damaged and newer comments', () => {
    const newer = first('b')
    const threads = threadsOf(
      [
        first('a'),
        { ...newer, customData: { ...newer.customData, v: 2 } },
        { id: 'c', customData: { annotation: 'comment' } },
        { id: 'd' },
      ],
      [users],
    )
    expect(ids(threads)).toEqual(['a'])
  })

  it('sorts threads by their last message, newest first', () => {
    const threads = threadsOf(
      [
        first('old', { sentAt: 100 }),
        first('active', { sentAt: 50 }),
        reply('r1', 'active', 2, { sentAt: 300 }),
        first('tie-b', { sentAt: 200 }),
        first('tie-a', { sentAt: 200 }),
      ],
      [users],
    )
    expect(ids(threads)).toEqual(['active', 'tie-a', 'tie-b', 'old'])
  })
})

describe('resolving', () => {
  it('has no late reply when the resolver had seen every message', () => {
    const [thread] = threadsOf(
      [first('a', { resolved: { messagesSeen: 2 } }), reply('r1', 'a', 2)],
      [users],
    )
    expect(thread).toMatchObject({ resolved: true, hasLateReply: false })
  })

  it('marks an unseen reply, even with the same order as a seen one', () => {
    const [thread] = threadsOf(
      [
        first('a', { resolved: { messagesSeen: 2 } }),
        reply('r1', 'a', 2),
        reply('r2', 'a', 2),
      ],
      [users],
    )
    expect(thread).toMatchObject({ resolved: true, hasLateReply: true })
    expect(ids(thread.messages)).toEqual(['a', 'r1', 'r2'])
  })

  it('never marks an open thread', () => {
    const [thread] = threadsOf([first('a'), reply('r1', 'a', 2)], [users])
    expect(thread).toMatchObject({ resolved: false, hasLateReply: false })
  })
})

describe('where a thread is', () => {
  it('names the component it is on', () => {
    const [thread] = threadsOf([first('a')], [users])
    expect(thread).toMatchObject({
      place: 'component',
      targetName: 'Users service',
    })
  })

  it('moves when its component is deleted, and back when it is restored', () => {
    const comments = [first('a')]
    const before = threadsOf(comments, [users])
    const [deleted] = threadsOf(comments, [{ ...users, isDeleted: true }])
    expect(deleted).toMatchObject({
      place: 'deletedComponent',
      targetName: 'Users service',
    })
    expect(threadsOf(comments, [users])).toEqual(before)
  })

  it('treats a component missing from the scene as deleted', () => {
    const [thread] = threadsOf([first('a')], [])
    expect(thread).toMatchObject({
      place: 'deletedComponent',
      targetName: null,
    })
  })

  it('has no name for a shape that is not a component', () => {
    const [thread] = threadsOf(
      [first('a')],
      [{ id: 'users', isDeleted: false }],
    )
    expect(thread).toMatchObject({ place: 'component', targetName: null })
  })

  it('stays on the board for a thread at a point', () => {
    const [thread] = threadsOf([first('a', { target: { x: 1, y: 2 } })], [])
    expect(thread).toMatchObject({ place: 'board', targetName: null })
  })
})

describe('list sections', () => {
  const gone = { elementId: 'gone' }
  const resolved = { messagesSeen: 1 }
  const threads = threadsOf(
    [
      first('on-component'),
      first('on-board', { target: { x: 0, y: 0 } }),
      first('on-deleted', { target: gone }),
      first('resolved', { resolved }),
      first('resolved-on-deleted', { resolved, target: gone }),
    ],
    [users],
  )

  it('puts each thread in exactly one section', () => {
    expect(ids(openThreads(threads))).toEqual(['on-board', 'on-component'])
    expect(ids(threadsOnDeleted(threads))).toEqual(['on-deleted'])
    expect(ids(resolvedThreads(threads))).toEqual([
      'resolved',
      'resolved-on-deleted',
    ])
  })

  it('counts only open threads that have a pin', () => {
    expect(openCount(threads)).toBe(2)
  })
})
