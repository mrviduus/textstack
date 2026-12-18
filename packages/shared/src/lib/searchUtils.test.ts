import { describe, it, expect } from 'vitest'
import { matchesQuery, normalizeForSearch, onShelf } from './searchUtils'

describe('normalizeForSearch', () => {
  it('strips diacritics + lowercases', () => {
    expect(normalizeForSearch('Tolstoï')).toBe('tolstoi')
    expect(normalizeForSearch('Frankenštein')).toBe('frankenstein')
    // Cyrillic "й" decomposes to "и" + combining breve — accepted for substring lenience
    expect(normalizeForSearch('Война и мир')).toBe('воина и мир')
  })
  it('handles null/undefined safely', () => {
    expect(normalizeForSearch(null)).toBe('')
    expect(normalizeForSearch(undefined)).toBe('')
  })
})

describe('matchesQuery', () => {
  const book = { title: 'Война и мир', author: 'Лев Толстой' }

  it('empty query matches everything', () => {
    expect(matchesQuery(book, '')).toBe(true)
    expect(matchesQuery(book, '   ')).toBe(true)
  })
  it('case-insensitive substring on title', () => {
    expect(matchesQuery({ title: 'War and Peace', author: null }, 'war')).toBe(true)
    expect(matchesQuery({ title: 'War and Peace', author: null }, 'WAR')).toBe(true)
  })
  it('substring on author', () => {
    expect(matchesQuery({ title: 'Hadji Murat', author: 'Leo Tolstoy' }, 'tolstoy')).toBe(true)
  })
  it('diacritics insensitive', () => {
    expect(matchesQuery({ title: 'Tolstoï', author: null }, 'tolstoi')).toBe(true)
    expect(matchesQuery({ title: 'Frankenstein', author: null }, 'Frankenštein')).toBe(true)
  })
  it('multi-word query: all terms must match', () => {
    expect(matchesQuery({ title: 'War and Peace', author: 'Tolstoy' }, 'war tolstoy')).toBe(true)
    expect(matchesQuery({ title: 'War and Peace', author: 'Tolstoy' }, 'war dickens')).toBe(false)
  })
  it('null fields handled', () => {
    expect(matchesQuery({ title: null, author: null }, 'foo')).toBe(false)
    expect(matchesQuery({ title: null, author: 'Tolstoy' }, 'tolstoy')).toBe(true)
  })
})

describe('onShelf', () => {
  const book = { title: 'Designing Data-Intensive Applications', author: 'Kleppmann', tags: ['Software Engineering', 'Філософія', 'C#'] }

  it('matches a shelf of two words as one name (#2002)', () => {
    expect(onShelf(book, 'Software Engineering')).toBe(true)
    expect(onShelf(book, 'software engineering')).toBe(true)
    expect(onShelf(book, 'Engineering')).toBe(false)
  })
  it('matches non-ASCII and symbol names', () => {
    expect(onShelf(book, 'Філософія')).toBe(true)
    expect(onShelf(book, 'C#')).toBe(true)
  })
  it('keeps every book when no shelf is chosen', () => {
    expect(onShelf(book, null)).toBe(true)
    expect(onShelf({ title: 'x', tags: null }, 'C#')).toBe(false)
  })
})

describe('matchesQuery reads only words', () => {
  it('treats "tag:" as a plain word, not a filter', () => {
    expect(matchesQuery({ title: 'Dune', author: 'Herbert', tags: ['scifi'] }, 'tag:scifi')).toBe(false)
  })
})
