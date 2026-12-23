// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { isObjectOnThisBoard, objectLink } from './objectLinks'

const origin = window.location.origin

beforeEach(() => {
  window.history.replaceState(null, '', '/?board=team#key=secret-edit-key')
})

describe('objectLink', () => {
  it('links to the object without the key', () => {
    expect(objectLink('shape-1')).toBe(`${origin}/?board=team&element=shape-1`)
  })

  it('replaces an object already in the address', () => {
    window.history.replaceState(null, '', '/?board=team&element=old#key=k')
    expect(objectLink('new')).toBe(`${origin}/?board=team&element=new`)
  })
})

describe('isObjectOnThisBoard', () => {
  it('accepts links it built', () => {
    expect(isObjectOnThisBoard(objectLink('shape-1'))).toBe(true)
  })

  it('treats a missing board name as demo, like the app does', () => {
    window.history.replaceState(null, '', '/?board=demo')
    expect(isObjectOnThisBoard(`${origin}/?element=a`)).toBe(true)
  })

  it.each([
    ['another board', `${origin}/?board=other&element=a`],
    ['this board, but no object', `${origin}/?board=team`],
    ['another site', 'https://example.com/?board=team&element=a'],
    ['another page', `${origin}/help?board=team&element=a`],
    ['something that is not a URL', 'not a url'],
  ])('leaves %s alone', (_name, link) => {
    expect(isObjectOnThisBoard(link)).toBe(false)
  })
})
