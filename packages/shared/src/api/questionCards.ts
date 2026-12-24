import type { ReviewCardDto, SubmitReviewResponse } from '../types/api'
import { authFetch, jsonBody } from './client'

/**
 * ADR-040: a question and an answer about a book, from the reader or their assistant, "Flashcards" in the app. The schedule is the
 * one of the saved words, and the server computes it. Online only.
 */
export interface QuestionCard {
  id: string
  bookId: string
  /** The TOC key of its chapter; null: the whole book. */
  chapterKey: string | null
  question: string
  answer: string
  /** `reader`, or `mcp`: the assistant. */
  source: string
  stage: number
  nextReviewAt: string
  lastReviewedAt: string | null
  /** Set when the reader knows the card: it is out of the review. */
  retiredAt: string | null
  createdAt: string
  updatedAt: string
  revision: number
}

/** The server's limits (`SyncLimits`). */
export const MAX_CARD_QUESTION = 500
export const MAX_CARD_ANSWER = 2000

const V2 = '/me/v2'
const ofBook = (bookId: string) => `${V2}/books/${encodeURIComponent(bookId)}/cards`

export const listCards = (bookId: string) => authFetch<QuestionCard[]>(ofBook(bookId))

/** A new card (the caller makes its `id`, so a retry makes no second card), or with `expectedRevision` an edit. */
export const saveCard = (bookId: string, id: string, card: { chapterKey: string | null; question: string; answer: string; expectedRevision?: number }) =>
  authFetch<QuestionCard>(`${ofBook(bookId)}/${id}`, jsonBody('PUT', card))

export const deleteCard = (id: string) => authFetch<void>(`${V2}/cards/${id}`, { method: 'DELETE' })

/** The due cards of a book for a review session; with nothing due, the cards nearest to due, as for the words. */
export async function getCardQueue(bookId: string, limit = 20): Promise<{ cards: ReviewCardDto[]; totalDue: number }> {
  const live = (await listCards(bookId)).filter((c) => !c.retiredAt)
    .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt))
  const due = live.filter((c) => Date.parse(c.nextReviewAt) <= Date.now())
  return {
    cards: (due.length ? due : live).slice(0, limit).map((c) => ({
      wordId: c.id, word: c.question, translation: null, definition: c.answer,
      reviewMode: 'flashcard', blankSentence: null, originalSentence: null, bookTitle: null, hint: null, explanation: null,
      // A word that is new shows its meaning first. A question asks from the start: the reader wrote the answer.
      isNew: false, options: null, correctOptionIndex: null,
    })),
    totalDue: due.length,
  }
}

/** One answer; a retry sends the same `operationId`. The stages have the names of the words' steps, so they do not show. */
export async function answerCard(a: { operationId: string; wordId: string; isCorrect: boolean }): Promise<SubmitReviewResponse> {
  const card = await authFetch<QuestionCard>(`${V2}/cards/${a.wordId}/reviews`, jsonBody('POST', { operationId: a.operationId, isCorrect: a.isCorrect }))
  return {
    wordId: card.id, previousStage: card.stage, newStage: card.stage, stageChanged: false,
    nextIntervalDays: 0, nextReviewAt: card.nextReviewAt, totalReviews: 0, correctReviews: 0,
  }
}
