import { afterEach, expect, it, vi } from 'vitest'

const share = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./shell', () => ({ Shell: { share } }))

import { startShare } from './share'

afterEach(() => { Reflect.deleteProperty(navigator, 'share'); share.mockClear() })

it('gives the WebView a navigator.share: the text and the link go to the system as one text', async () => {
  startShare()
  await navigator.share({ title: 'Dune', url: 'https://x/b?k=1' })
  await navigator.share({ text: 'Ann invites you', url: 'https://x/i' })
  expect(share.mock.calls).toEqual([[{ title: 'Dune', text: 'https://x/b?k=1' }], [{ title: undefined, text: 'Ann invites you\nhttps://x/i' }]])
})

it('keeps a navigator.share that is there', () => {
  const own = vi.fn()
  navigator.share = own
  startShare()
  expect(navigator.share).toBe(own)
})
