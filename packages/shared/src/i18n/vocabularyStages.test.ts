import { describe, it, expect } from 'vitest'
import en from './en.json'

// The vocabulary list and the review name a word's stage with `t(`vocabulary.stages.${stage}`)`. A built key has
// no literal in the code, so a clean-up once deleted these five names, and the screens showed the raw keys.
describe('the stages of a word', () => {
  it('each of the five stages (SrsEngine: 0 New to 4 Mastered) has a name', () => {
    const stages = (en as { vocabulary: { stages?: Record<string, string> } }).vocabulary.stages ?? {}
    expect(stages).toEqual({ '0': 'New', '1': 'Recognition', '2': 'Recall', '3': 'Context', '4': 'Mastered' })
  })

  // The same clean-up took the names of the vocabulary's stage tabs (`t(`vocabulary.filters.${tab}`)`).
  it('each stage tab of the vocabulary has a name', () => {
    const filters = (en as { vocabulary: { filters: Record<string, string> } }).vocabulary.filters
    expect(filters).toMatchObject({ all: 'All', new: 'New', learning: 'Learning', mastered: 'Mastered' })
  })
})
