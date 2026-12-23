import { describe, expect, it } from 'vitest'
import { translateBody } from './translation'

describe('translateBody', () => {
  it('TR-1: a tapped word sends its sentence and bookId', () => {
    expect(translateBody('pocketed', 'en', 'pt', { sentence: ' He pocketed the coins. ', bookId: 'b1' }))
      .toEqual({ text: 'pocketed', sourceLang: 'en', targetLang: 'pt', sentence: 'He pocketed the coins.', bookId: 'b1' })
  })

  it('TR-1: a short selection (<= 3 words, <= 40 chars) sends its sentence', () => {
    expect(translateBody('pocketed the coins', 'en', 'pt', { sentence: 'He pocketed the coins.' }).sentence)
      .toBe('He pocketed the coins.')
  })

  it('TR-1: a passage, a long spaceless run, or the sentence itself sends no sentence', () => {
    const s = 'He pocketed the coins and left.'
    expect(translateBody('He pocketed the coins', 'en', 'pt', { sentence: s }).sentence).toBeUndefined()
    expect(translateBody('a'.repeat(41), 'ja', 'en', { sentence: 'a'.repeat(41) + 'b' }).sentence).toBeUndefined()
    expect(translateBody(s, 'en', 'pt', { sentence: s }).sentence).toBeUndefined()
  })

  it('TR-1: the text is sent trimmed', () => {
    expect(translateBody(' wound\n', 'en', 'pt').text).toBe('wound')
  })

  it('TR-1: no context sends only text and languages', () => {
    expect(translateBody('hello', 'en', 'uk', { sentence: '  ', bookId: null }))
      .toEqual({ text: 'hello', sourceLang: 'en', targetLang: 'uk' })
  })
})
