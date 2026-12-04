-- 0026_examples_in_word — a card keeps its examples in a jsonb array (#1783 S3)
--
-- What:  1. ALTER TABLE public.vocabulary_words ADD examples jsonb (an array; '[]' when the card has none). One element
--           per example: {id, operationId, payloadSha256, bookId, fileId, chapterKey, bookTitle, sentence,
--           contextualTranslation, createdAt}; a null field is left out.
--        2. Copy the live vocabulary_examples rows into it, oldest first (the order of the reads).
--        3. vocabulary_examples loses its two provenance FKs (to books and book_files), and vocabulary_reviews its
--           unique operation key. Neither table is used now; both drop in S4.
-- Why:   a small list that is always read whole lives in its parent (#1783).
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: a new column with a default. The code of this slice names neither old table, so S4 can drop them;
--        the running Api still names both, so they stay until then. The running Api still writes vocabulary_examples
--        in the deploy window, and its merge moves and repoints the table's rows, not the arrays. So S4 first copies
--        every row whose id is in no array, and repairs an element whose book or file is gone from the row of its id.
--        The new code's merge moves cards by user_id, and the cascade carries the old tables' rows: no deferred FK may
--        refuse the commit for a book id the new code does not repoint, and no answer key may collide. The examples'
--        unique operation key stays: the running Api's upsert needs it as the arbiter. Accepted until S4: a merge fails
--        when the guest's card and an account card of another word hold one operation id. A device does not reuse an
--        operation id for another word. The Api counts this file for readiness, so /me/v2
--        answers 503 until it is applied; compose runs the migrator first.
-- Down:  0026_examples_in_word.down.sql writes the arrays back into the table, puts the FKs and the key back and drops
--        the column.

ALTER TABLE public.vocabulary_words
    ADD COLUMN examples jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT ck_vocabulary_words_examples CHECK (jsonb_typeof(examples) = 'array');

UPDATE public.vocabulary_words w SET examples = x.items
FROM (
    SELECT user_id, word_id, jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'id', id, 'operationId', operation_id, 'payloadSha256', payload_sha256, 'bookId', book_id, 'fileId', file_id,
               'chapterKey', chapter_key, 'bookTitle', book_title, 'sentence', sentence,
               'contextualTranslation', contextual_translation, 'createdAt', created_at)) ORDER BY created_at, id) AS items
    FROM public.vocabulary_examples
    WHERE deleted_at IS NULL
    GROUP BY user_id, word_id
) x
WHERE x.user_id = w.user_id AND x.word_id = w.id;

ALTER TABLE public.vocabulary_examples
    DROP CONSTRAINT fk_vocabulary_examples_books_user_id_book_id,
    DROP CONSTRAINT fk_vocabulary_examples_book_files_user_id_book_id_file_id;
ALTER TABLE public.vocabulary_reviews DROP CONSTRAINT ak_vocabulary_reviews_user_id_operation_id;

COMMENT ON TABLE public.vocabulary_examples IS
    'Vocabulary. Not used: a card keeps its examples in vocabulary_words.examples since 0026. Drops in S4.';
COMMENT ON TABLE public.vocabulary_reviews IS
    'Vocabulary. Not used: a card keeps its last answers in vocabulary_words.last_review_* since 0025. Drops in S4.';
