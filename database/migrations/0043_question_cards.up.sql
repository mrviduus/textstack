-- 0043_question_cards — the question cards of a book, "Flashcards" in the app (#2118, ADR-040)
--
-- What:  CREATE TABLE words.question_cards: a question and an answer that the reader writes, with the review
--        schedule of a word. last_review_operation_id is the last answer, so a repeated one is not applied twice.
-- Why:   a question is not a word (no language key, no translation), and a book has many of them.
-- Issue: https://github.com/mrviduus/textstack/issues/2118
-- Compatibility: a new table. The running Api does not name it, so the deploy window is safe.
-- Down:  0043_question_cards.down.sql drops the table with its cards.

CREATE TABLE words.question_cards (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    book_id uuid NOT NULL,
    chapter_key text,
    question text NOT NULL,
    answer text NOT NULL,
    source text NOT NULL DEFAULT 'reader',
    stage integer NOT NULL DEFAULT 0,
    interval_days numeric NOT NULL DEFAULT 0,
    consecutive_correct integer NOT NULL DEFAULT 0,
    next_review_at timestamptz NOT NULL DEFAULT now(),
    last_reviewed_at timestamptz,
    last_review_operation_id uuid,
    retired_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    revision bigint NOT NULL DEFAULT 1,
    CONSTRAINT pk_question_cards PRIMARY KEY (id),
    CONSTRAINT ck_question_cards_question CHECK (btrim(question) <> '' AND length(question) <= 500),
    CONSTRAINT ck_question_cards_answer CHECK (btrim(answer) <> '' AND length(answer) <= 2000),
    CONSTRAINT ck_question_cards_source CHECK (source IN ('reader', 'mcp')),
    CONSTRAINT ck_question_cards_stage CHECK (stage >= 0),
    CONSTRAINT ck_question_cards_interval_days CHECK (interval_days >= 0),
    CONSTRAINT ck_question_cards_consecutive_correct CHECK (consecutive_correct >= 0),
    CONSTRAINT ck_question_cards_revision CHECK (revision > 0),
    CONSTRAINT fk_question_cards_books_user_id_book_id FOREIGN KEY (user_id, book_id)
        REFERENCES reading.books (user_id, id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX ix_question_cards_user_id_book_id ON words.question_cards (user_id, book_id);
COMMENT ON TABLE words.question_cards IS
    'Vocabulary. A question and an answer that the reader wrote about a book, with its review schedule; deleted with its book.';
