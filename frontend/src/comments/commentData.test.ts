import { describe, expect, it } from 'vitest'
import {
  hasCommentAnnotation,
  MAX_MESSAGE_LENGTH,
  MAX_ORDER,
  readComment,
} from './commentData.ts'

const thread = {
  v: 1,
  annotation: 'comment',
  kind: 'thread',
  target: { elementId: 'users' },
  resolved: null,
  author: 'Kathy',
  text: 'Should this cache sessions?',
  sentAt: 1_000,
  order: 1,
}

const reply = {
  v: 1,
  annotation: 'comment',
  kind: 'reply',
  threadId: 'thread-1',
  author: 'Tim',
  text: 'Yes',
  sentAt: 2_000,
  order: 2,
}

const read = (customData: unknown) => readComment({ customData })

describe('hasCommentAnnotation', () => {
  it('is true for a comment, even a damaged or newer one', () => {
    expect(hasCommentAnnotation({ customData: thread })).toBe(true)
    expect(hasCommentAnnotation({ customData: { ...thread, v: 2 } })).toBe(true)
    expect(
      hasCommentAnnotation({ customData: { annotation: 'comment' } }),
    ).toBe(true)
  })

  it.each([
    undefined,
    null,
    'comment',
    ['comment'],
    {},
    { v: 1, annotation: 'card', part: 'name' },
    { v: 1, kind: 'service', name: 'Users', props: {} },
  ])('is false for %j', (customData) => {
    expect(hasCommentAnnotation({ customData })).toBe(false)
  })
})

describe('readComment', () => {
  it('reads a thread on a component', () => {
    expect(read(thread)).toEqual(thread)
  })

  it('reads a thread at a point, including the origin', () => {
    const atPoint = { ...thread, target: { x: 0, y: -20.5 } }
    expect(read(atPoint)).toEqual(atPoint)
  })

  it('reads a resolved thread', () => {
    const resolved = { ...thread, resolved: { messagesSeen: 1 } }
    expect(read(resolved)).toEqual(resolved)
  })

  it('reads a reply', () => {
    expect(read(reply)).toEqual(reply)
  })

  it('ignores the deleted mark, which every comment element has', () => {
    const element = { isDeleted: true, customData: reply }
    expect(readComment(element)).toEqual(reply)
  })

  it('accepts text longer than the limit for new messages', () => {
    const long = { ...reply, text: 'a'.repeat(MAX_MESSAGE_LENGTH + 1) }
    expect(read(long)).toEqual(long)
  })

  it('accepts the highest order', () => {
    expect(read({ ...reply, order: MAX_ORDER })).not.toBeNull()
  })

  it.each([undefined, null, 'comment', [thread], {}])(
    'rejects customData that is %j',
    (customData) => {
      expect(read(customData)).toBeNull()
    },
  )

  it.each([
    ['a newer version', { v: 2 }],
    ['another annotation', { annotation: 'card' }],
    ['an unknown kind', { kind: 'note' }],
    ['a missing author', { author: undefined }],
    ['text that is not a string', { text: 5 }],
    ['a time that is not a number', { sentAt: '2027-01-01' }],
    ['a time that is not finite', { sentAt: Infinity }],
    ['an order of zero', { order: 0 }],
    ['an order that is not whole', { order: 1.5 }],
    ['an order above the cap', { order: MAX_ORDER + 1 }],
    ['an order that is not a number', { order: '1' }],
  ])('rejects %s', (_, change) => {
    expect(read({ ...thread, ...change })).toBeNull()
    expect(read({ ...reply, ...change })).toBeNull()
  })

  it.each([
    ['no target', { target: undefined }],
    ['an empty component id', { target: { elementId: '' } }],
    ['only half a point', { target: { x: 1 } }],
    ['a point that is not finite', { target: { x: 1, y: NaN } }],
    ['a missing resolved state', { resolved: undefined }],
    ['a resolved state that is true', { resolved: true }],
    ['a resolved state with no count', { resolved: {} }],
    ['a resolved state that saw nothing', { resolved: { messagesSeen: 0 } }],
    ['a resolved count that is not whole', { resolved: { messagesSeen: 1.5 } }],
  ])('rejects a thread with %s', (_, change) => {
    expect(read({ ...thread, ...change })).toBeNull()
  })

  it.each([undefined, '', 7])(
    'rejects a reply whose threadId is %j',
    (threadId) => {
      expect(read({ ...reply, threadId })).toBeNull()
    },
  )
})
