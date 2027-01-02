/**
 * Vocabulary on V2 (#1025 M2.7), for both clients: the card list, saves, edits, deletes, restores
 * and the review queue on `/me/v2/vocabulary/*`, mapped onto the legacy DTOs so the pages and hooks
 * are unchanged. Stats, settings, clusters, lookups and pending words stay legacy whatever the flag
 * (V2 holds no such data, ADR-031 D6). The platform gives the id source, a book's current file and
 * the session's revision cache.
 */
import * as syncApi from './sync'
import type { Word } from './sync'
import { clip } from '../reader/textAnchor'
import { MAX_VOCABULARY_TEXT } from '../vocabularyConstants'
import type { VocabularyWordDto, SaveWordResponseDto, ReviewCardDto, WeeklyProgressDto, SubmitReviewResponse } from '../types/api'

export interface VocabularyPlatform {
  /** A v4 uuid. */
  newId(): string
  /** The book's current file id, or null (unknown, or no file). */
  fileIdOf(bookId: string): Promise<string | null>
  /** The cards last read or written, by id (a revision to write on; a practice answer's card) — the session's store, emptied with it. */
  cards: Map<string, Word>
  /**
   * The app's store epoch, bumped when `cards` is emptied (sign-out, another account). A call that
   * outlives a bump remembers, writes and returns nothing of the previous account's (#1151).
   */
  epoch: () => number
}

export interface WordSaveInput {
  word: string
  language: string
  translation?: string | null
  definition?: string | null
  chapterId?: string | null
  userBookId?: string | null
  sentence?: string | null
  bookTitle?: string | null
  /** The caller's when it queued the save offline, so a replay is the same card and operation (PDD rule 13). */
  id?: string
  operationId?: string
}

export function toVocabWord(w: Word): VocabularyWordDto {
  const example = w.examples[0]
  return {
    id: w.id,
    word: w.word,
    language: w.language,
    translation: w.translation,
    definition: w.definition,
    editionId: null,
    chapterId: example?.chapterKey ?? null,
    userBookId: example?.bookId ?? null,
    sentence: example?.sentence ?? null,
    bookTitle: example?.bookTitle ?? null,
    hint: null,
    stage: w.stage,
    intervalDays: w.intervalDays,
    consecutiveCorrect: w.consecutiveCorrect,
    nextReviewAt: w.nextReviewAt,
    lastReviewedAt: w.lastReviewedAt,
    totalReviews: 0,
    correctReviews: 0,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  }
}

const nullable = (text: string | null | undefined, max: number) => (text?.trim() ? clip(text, max) : null)

const response = (outcome: 'srs' | 'deleted', w: Word): SaveWordResponseDto =>
  ({ outcome, word: toVocabWord(w), pendingId: null, lookupId: null, tapsRemaining: null, reason: null })

/** #1958: a saved word with an example in one book: its examples' chapters (none: book level, never a guess). */
export interface BookWord {
  id: string
  word: string
  translation: string | null
  definition: string | null
  /** The first example of the book: its sentence and the translation saved with it. */
  sentence: string | null
  contextualTranslation: string | null
  /** The chapter of that first example. */
  chapterKey: string | null
  chapterKeys: string[]
  /** The reader knows the word: no review shows it again. */
  retired: boolean
}

export function createVocabulary({ newId, fileIdOf, cards, epoch }: VocabularyPlatform) {
  /**
   * One call's view of the session: `remember` caches a card, `check` refuses a server write
   * (`SessionChangedError`) and `stale` empties a read, once the epoch moved since the call started.
   */
  const session = (started = epoch()) => {
    const stale = () => epoch() !== started
    return {
      stale,
      remember: (w: Word) => {
        if (!stale()) cards.set(w.id, w)
        return w
      },
      check: () => {
        if (stale()) throw new syncApi.SessionChangedError()
      },
    }
  }

  /** Every live card. ponytail: a full pull per list, no local store (R6). */
  const liveWords = async ({ remember } = session()) => (await syncApi.pullFeed<Word>('vocabulary')).items.filter((w) => !w.deletedAt).map(remember)

  /**
   * A save from the reader: one card by key (an existing one keeps its id and comes back), plus the
   * sentence as an example on a user book. A word the reader deleted earlier answers `deleted`
   * with the tombstone, and `restoreWord` brings it back.
   */
  async function saveWord(data: WordSaveInput): Promise<SaveWordResponseDto> {
    if (data.word.trim().length > MAX_VOCABULARY_TEXT) throw new RangeError(`Vocabulary supports up to ${MAX_VOCABULARY_TEXT} characters`)
    const { remember, check } = session()
    const sentence = nullable(data.sentence, 1000)
    const bookId = data.userBookId ?? null
    const fileId = bookId ? await fileIdOf(bookId).catch(() => null) : null
    check()
    try {
      return response('srs', remember(await syncApi.saveWord({
        id: data.id ?? newId(),
        language: data.language,
        word: data.word.trim(),
        translation: nullable(data.translation, 500),
        definition: nullable(data.definition, 2000),
        example: sentence ? {
          operationId: data.operationId ?? newId(),
          sentence,
          bookId,
          fileId,
          chapterKey: bookId ? data.chapterId ?? null : null,
          bookTitle: nullable(data.bookTitle, 500),
        } : undefined,
      })))
    } catch (e) {
      const err = syncApi.syncErrorOf(e)
      if (err?.code !== 'deleted' || !err.current) throw e
      return response('deleted', remember(err.current as Word))
    }
  }

  /** Bring a deleted card back, on the revision its tombstone carried. */
  async function restoreWord(id: string): Promise<VocabularyWordDto> {
    const { remember, check } = session()
    const revision = cards.get(id)?.revision ?? remember(await syncApi.getWord(id)).revision
    check()
    return toVocabWord(remember(await syncApi.restoreWord(id, revision)))
  }

  async function deleteWord(id: string): Promise<void> {
    await syncApi.deleteWord(id)
    cards.delete(id)
  }

  /** "Delete all" as one DELETE per live card. ponytail: per-item requests; a bulk route if libraries grow. */
  async function deleteAllWords(): Promise<{ deleted: number }> {
    const s = session()
    const live = await liveWords(s)
    for (const w of live) {
      s.check()
      await deleteWord(w.id)
    }
    return { deleted: live.length }
  }

  /** #1958: the saved words with an example in this book (saved words only: no history of the words looked up). */
  async function getBookWords(bookId: string): Promise<BookWord[]> {
    const s = session()
    const live = await liveWords(s)
    if (s.stale()) return []
    return live.flatMap((w) => {
      const ex = w.examples.filter((e) => e.bookId === bookId)
      return ex.length ? [{
        id: w.id, word: w.word, translation: w.translation, definition: w.definition,
        sentence: ex[0].sentence ?? null, contextualTranslation: ex[0].contextualTranslation ?? null,
        chapterKey: ex[0].chapterKey ?? null,
        chapterKeys: [...new Set(ex.flatMap((e) => (e.chapterKey ? [e.chapterKey] : [])))],
        retired: !!w.retiredAt,
      }] : []
    })
  }

  /** The list page's query, applied to the full pull: stage ('0', '1,2,3'), search, sort, paging. */
  async function getWords(params?: { stage?: string; search?: string; sort?: string; limit?: number; offset?: number }): Promise<{ total: number; items: VocabularyWordDto[] }> {
    const s = session()
    const live = await liveWords(s)
    if (s.stale()) return { total: 0, items: [] }
    let items = live.map(toVocabWord)
    if (params?.stage) {
      const stages = params.stage.split(',').map(Number)
      items = items.filter((w) => stages.includes(w.stage))
    }
    const q = params?.search?.trim().toLowerCase()
    if (q) items = items.filter((w) => w.word.toLowerCase().includes(q) || w.translation?.toLowerCase().includes(q))
    const by: Record<string, (a: VocabularyWordDto, b: VocabularyWordDto) => number> = {
      alphabetical: (a, b) => a.word.localeCompare(b.word),
      due: (a, b) => a.nextReviewAt.localeCompare(b.nextReviewAt),
      recent: (a, b) => b.createdAt.localeCompare(a.createdAt),
    }
    items.sort(by[params?.sort ?? 'recent'] ?? by.recent)
    const offset = params?.offset ?? 0
    return { total: items.length, items: items.slice(offset, params?.limit ? offset + params.limit : undefined) }
  }

  async function getReaderVocab(): Promise<{ id: string; word: string; stage: number; translation?: string; language: string }[]> {
    const s = session()
    const live = await liveWords(s)
    return s.stale() ? [] : live.map((w) => ({ id: w.id, word: w.word, stage: w.stage, translation: w.translation ?? undefined, language: w.language }))
  }

  /** An edit on the revision last read; lost to another device's edit, it is decided again on what that card holds. */
  async function updateWord(id: string, data: { translation?: string | null; definition?: string | null; onlyIfEmpty?: boolean }): Promise<VocabularyWordDto> {
    const { remember, check } = session()
    const patch = (expectedRevision: number) => (check(), syncApi.patchWord(id, {
      expectedRevision,
      ...(data.translation !== undefined && { translation: nullable(data.translation, 500) }),
      ...(data.definition !== undefined && { definition: nullable(data.definition, 2000) }),
    }))
    let card: Word | null = data.onlyIfEmpty ? remember(await syncApi.getWord(id)) : null
    for (let retried = false; ; retried = true) {
      // TR-2: an automatic fill never replaces a translation — checked against every card it would land on.
      if (data.onlyIfEmpty && card?.translation) return toVocabWord(card)
      try {
        return toVocabWord(remember(await patch(card?.revision ?? cards.get(id)?.revision ?? remember(await syncApi.getWord(id)).revision)))
      } catch (e) {
        const err = syncApi.syncErrorOf(e)
        if (retried || err?.code !== 'stale_revision' || !err.current) throw e
        card = remember(err.current as Word) // another device edited it: decide again on what it holds now
      }
    }
  }

  /**
   * The due cards as flashcards; with `includeAll` (practice) and nothing due, the cards nearest to
   * due, as legacy's practice falls back. ponytail: flashcards only — multiple choice needs
   * distractors, a server feature V2 does not have (ADR-031 D6); the fallback sorts the full pull.
   * With `bookId` (#2113), the words with an example in this book, each with its sentence there: the same cards on the
   * same schedule, so an answer here counts everywhere.
   */
  async function getReviewQueue(limit?: number, includeAll?: boolean, bookId?: string): Promise<{ cards: ReviewCardDto[]; totalDue: number; weeklyProgress: WeeklyProgressDto | null }> {
    const s = session()
    const exampleOf = (w: Word) => (bookId ? w.examples.find((e) => e.bookId === bookId) : w.examples[0])
    // The due route knows no book: a book's queue is read from the full pull.
    const nearest = async () => (await liveWords(s)).filter((w) => !w.retiredAt && (!bookId || exampleOf(w)))
      .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt))
    const ofBook = bookId ? await nearest() : null
    let due = ofBook ? ofBook.filter((w) => Date.parse(w.nextReviewAt) <= Date.now()).slice(0, limit) : (await syncApi.getDue(limit)).map(s.remember)
    const totalDue = due.length
    if (!due.length && includeAll) due = (ofBook ?? await nearest()).slice(0, limit ?? 20)
    if (s.stale()) return { cards: [], totalDue: 0, weeklyProgress: null }
    return {
      cards: due.map((w) => ({
        wordId: w.id, word: w.word, translation: w.translation, definition: w.definition,
        reviewMode: 'flashcard', blankSentence: null, originalSentence: exampleOf(w)?.sentence ?? null,
        bookTitle: exampleOf(w)?.bookTitle ?? null, hint: null, explanation: null, isNew: w.stage === 0,
        options: null, correctOptionIndex: null,
      })),
      totalDue,
      weeklyProgress: null,
    }
  }

  /**
   * One answer; the server schedules it (S3). `operationId` is the answer's: a retry of it sends the
   * same one. A practice answer is not posted — V2 has no practice, and a posted review moves the
   * card's schedule (legacy's practice leaves it alone) — and reports the card unchanged.
   */
  async function submitReview(data: { wordId: string; isCorrect: boolean; responseTimeMs: number; reviewMode?: string; operationId?: string; isPractice?: boolean }): Promise<SubmitReviewResponse> {
    const { remember } = session()
    if (data.isPractice) {
      const w = cards.get(data.wordId)
      return {
        wordId: data.wordId, previousStage: w?.stage ?? 0, newStage: w?.stage ?? 0, stageChanged: false,
        nextIntervalDays: w?.intervalDays ?? 0, nextReviewAt: w?.nextReviewAt ?? new Date().toISOString(), totalReviews: 0, correctReviews: 0,
      }
    }
    const { review, word } = await syncApi.recordReview({
      operationId: data.operationId ?? newId(),
      wordId: data.wordId,
      reviewMode: data.reviewMode || 'review',
      isCorrect: data.isCorrect,
      responseTimeMs: Math.max(0, Math.round(data.responseTimeMs)),
      clientRecordedAt: new Date().toISOString(),
    })
    remember(word)
    return {
      wordId: word.id,
      previousStage: review.stageBefore,
      newStage: review.stageAfter,
      stageChanged: review.stageBefore !== review.stageAfter,
      nextIntervalDays: word.intervalDays,
      nextReviewAt: word.nextReviewAt,
      totalReviews: 0,
      correctReviews: 0,
    }
  }

  return {
    saveWord, restoreWord, deleteWord, deleteAllWords, getWords, getBookWords, getReaderVocab, updateWord,
    getReviewQueue, submitReview,
  }
}
