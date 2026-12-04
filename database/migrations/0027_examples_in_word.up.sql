-- 0027_examples_in_word — a card keeps its examples in a jsonb array (#1783 S3)
--
-- What:  1. ALTER TABLE public.vocabulary_words ADD examples jsonb (an array; '[]' when the card has none). One element
--           per example: {id, operationId, payloadSha256, bookId, fileId, chapterKey, bookTitle, sentence,
--           contextualTranslation, createdAt}; a null field is left out.
--        2. Copy the live vocabulary_examples rows into it, oldest first (the order of the reads).
--        3. vocabulary_examples loses its two provenance FKs (to books and book_files), and its comment says that it
--           is not used.
-- Why:   a small list that is always read whole lives in its parent (#1783). The table drops in S4.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: a new column with a default. The running Api still writes vocabulary_examples in the deploy window;
--        S4 copies those rows before it drops the table. The new code's merge does not repoint the table's book ids,
--        so the deferred FKs would refuse the merge's commit: they go. The table keeps its unique operation key: the
--        old Api's upsert needs it as the arbiter. The Api counts this file for readiness, so /me/v2 answers 503
--        until it is applied; compose runs the migrator first.
-- Down:  0027_examples_in_word.down.sql writes the arrays back into the table, puts the FKs back and drops the column.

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

COMMENT ON TABLE public.vocabulary_examples IS
    'Vocabulary. Not used: a card keeps its examples in vocabulary_words.examples since 0027. Drops in S4.';
