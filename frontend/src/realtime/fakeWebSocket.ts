import type { BoardKeys } from './boardKeys'

// Keys that need no page address or storage. They pass on the server's answer.
export const fakeBoardKeys: BoardKeys = {
  hello: () => ({ type: 'hello', claim: 'test-claim' }),
  accepted: ({ access }) => ({ level: access }),
}
export const fakeHello = JSON.stringify(fakeBoardKeys.hello())

// Stands in for the browser's WebSocket so tests need no server.
// Unlike a real socket, close() calls onclose straight away rather than
// later, so don't rely on that ordering in connection.ts.
export class FakeWebSocket {
  static instances: FakeWebSocket[] = []

  url: string
  sent: string[] = []
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.closed = true
    this.onclose?.({ code: 1005 })
  }

  // Helpers that act like the server.
  serverOpens() {
    this.onopen?.()
  }
  serverSends(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
  // 1006 is what browsers report when a connection is lost.
  serverDrops(code = 1006) {
    this.onclose?.({ code })
  }
  serverRefuses() {
    this.serverDrops(4003)
  }
}
