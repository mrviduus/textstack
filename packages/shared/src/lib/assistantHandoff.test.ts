import { describe, it, expect } from 'vitest'
import { buildHandoffBrief, buildNotesDiscussBrief, feedbackBrief, handoffUrl, MAX_BRIEF_CHARS } from './assistantHandoff'

/**
 * The handoff is a LINK the reader sees prefilled. These tests pin what breaks silently: a brief
 * that grows past what a URL can carry, an id that goes missing, and internals (tool names,
 * "connector") leaking back into a message written for a person.
 */
const TOOL_NAMES = ['get_book', 'get_chapter', 'get_my_book', 'get_my_chapter', 'get_my_insights', 'save_insight', 'connector']

describe('buildHandoffBrief', () => {
  const book = {
    title: 'Designing Data-Intensive Applications',
    author: 'Martin Kleppmann',
    bookId: '77777777-7777-7777-7777-777777777777',
    progressFraction: 0.424,
    chapterTitle: 'Replication',
  }

  it('is one human sentence plus the id line for an upload', () => {
    expect(buildHandoffBrief(book)).toBe(
      'Let\'s discuss "Designing Data-Intensive Applications" by Martin Kleppmann in TextStack. ' +
      'I\'m about 42% in, at "Replication".\n\n' +
      '(TextStack: book 77777777-7777-7777-7777-777777777777)')
  })

  it('names no tools and does not mention the connector', () => {
    const briefs = [
      buildHandoffBrief(book),
      buildHandoffBrief({ title: 'Dracula', editionId: '33333333-3333-3333-3333-333333333333', slug: 'dracula' }),
    ]
    for (const b of briefs) for (const t of TOOL_NAMES) expect(b).not.toContain(t)
  })

  it('gives a catalog book BOTH slug and editionId — read tools take one, insight tools the other', () => {
    const brief = buildHandoffBrief({
      title: 'Dracula',
      editionId: '33333333-3333-3333-3333-333333333333',
      slug: 'dracula',
    })
    expect(brief).toContain('(TextStack: catalog dracula, edition 33333333-3333-3333-3333-333333333333)')
    expect(brief).not.toContain('book ')
  })

  it('an upload carries no edition', () => {
    expect(buildHandoffBrief(book)).not.toContain('edition')
  })

  it('omits the id line when there is no id', () => {
    expect(buildHandoffBrief({ title: 'Dracula' })).toBe('Let\'s discuss "Dracula" in TextStack.')
  })

  it('reads the fraction as a fraction — the defect this field is named after', () => {
    // Progress is stored as 0..1 everywhere in this codebase. Taking it as "0-100" made
    // Math.round(0.42) === 0, so a reader 42% in opened a chat that said "about 0% in".
    expect(buildHandoffBrief({ title: 'D', progressFraction: 0.424 })).toContain('42%')
    expect(buildHandoffBrief({ title: 'D', progressFraction: 0.07 })).toContain('7%')
    expect(buildHandoffBrief({ title: 'D', progressFraction: 1 })).toContain('100%')
  })

  it('says nothing rather than "about 0% in" when barely started or not started', () => {
    for (const f of [0, 0.001, null, undefined]) {
      expect(buildHandoffBrief({ title: 'Dracula', progressFraction: f })).not.toContain('%')
    }
  })

  it('caps the brief and keeps the id when every text field is huge', () => {
    const brief = buildHandoffBrief({
      title: 'T'.repeat(5000),
      author: 'A'.repeat(5000),
      chapterTitle: 'C'.repeat(5000),
      bookId: '77777777-7777-7777-7777-777777777777',
    })
    expect(brief.length).toBeLessThanOrEqual(MAX_BRIEF_CHARS)
    expect(brief).toContain('(TextStack: book 77777777-7777-7777-7777-777777777777)')
  })

  it('keeps the encoded URL inside the safe ~2000-character floor', () => {
    const url = handoffUrl('claude', buildHandoffBrief({
      title: 'T'.repeat(5000),
      bookId: '77777777-7777-7777-7777-777777777777',
    }))
    expect(url.length).toBeLessThanOrEqual(2000)
  })
})

describe('handoffUrl', () => {
  it('opens a NEW conversation on each service with the brief prefilled', () => {
    expect(handoffUrl('claude', 'hello there')).toBe('https://claude.ai/new?q=hello%20there')
    expect(handoffUrl('chatgpt', 'hello there')).toBe('https://chatgpt.com/?q=hello%20there')
  })

  it('encodes characters that would otherwise break the query', () => {
    const url = handoffUrl('claude', 'a & b "quoted" #1')
    expect(url).not.toContain(' ')
    expect(url).not.toContain('"')
    expect(url).toContain('%26')
    expect(url).toContain('%23')
  })
})

describe('feedbackBrief', () => {
  it('carries the draft and the app, and asks the assistant to send it when the reader agrees', () => {
    const brief = feedbackBrief('  the list jumps ', 'android 1.2.0 (121)')
    expect(brief).toContain('"the list jumps"')
    expect(brief).toContain('(android 1.2.0 (121))')
    expect(brief).toContain('send it to TextStack as feedback')
    // A connector with an old tool list cannot send: the reader still gets the text.
    expect(brief).toContain('If you cannot send it, give me the final text')
  })

  it('names the category when the reader chose one, and asks an idea its own questions', () => {
    expect(feedbackBrief('it jumps', 'web')).toContain('I want to send feedback about the TextStack app (web).')
    expect(feedbackBrief('it jumps', 'web', true, 'bug')).toContain('I want to report a bug in the TextStack app (web).')
    const idea = feedbackBrief('poems', 'web', true, 'idea')
    expect(idea).toContain('I want to share an idea for the TextStack app (web).')
    expect(idea).not.toContain('what happened')
  })

  it('with no connector, asks for a text to paste back, not for a send', () => {
    const brief = feedbackBrief('it jumps', 'web', false)
    expect(brief).toContain('paste it into the TextStack app')
    expect(brief).not.toContain('send it to TextStack')
  })

  it('has no draft line for an empty draft, and stays under the cap for a long one', () => {
    expect(feedbackBrief(' ', 'web')).not.toContain('My draft')
    expect(feedbackBrief('x'.repeat(5000), 'web').length).toBeLessThanOrEqual(MAX_BRIEF_CHARS)
  })
})

describe('buildNotesDiscussBrief (#1961)', () => {
  it('asksForTheReadersOwnRecords_ByTheBookIdLine_WithNoBookText', () => {
    const brief = buildNotesDiscussBrief({ title: 'Walden', author: 'Henry David Thoreau', bookId: 'b1', progressFraction: 0.4, chapterTitle: 'The Pond' })
    expect(brief).toContain('my notes on "Walden" by Henry David Thoreau')
    expect(brief).toContain('get_my_insights, list_checkpoints, list_my_book_highlights')
    expect(brief.endsWith('(TextStack: book b1)')).toBe(true)
    // Where the reader is, a chapter's words: none of the book goes out.
    expect(brief).not.toContain('The Pond')
  })
})
