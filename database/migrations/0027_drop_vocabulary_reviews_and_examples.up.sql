-- 0027_drop_vocabulary_reviews_and_examples — the two vocabulary tables go; a card keeps its last answers (0025) and
-- its examples (0026) in its own row (#1783 S4)
--
-- What:  1. No sync of vocabulary_reviews, although 0025's header promised one: no code wrote the table since PR #1786,
--           and on 2026-12-03 every row of a card on production was in that card's last_review_operation_ids (the
--           last answer was 12 hours before 0025 ran). Accepted: on another database, an answer of the window of 0025
--           is not added, and a retry of it is applied again.
--        2. A final sync of vocabulary_examples. In the deploy window of 0026 the old Api wrote the table, and its
--           merge moved and repointed the table's rows, not the arrays. So:
--           a. a live row whose id is in no array joins its card's array, unless the card has its operation;
--           b. an element that names a missing book or file takes the book, file, chapter key and hash of the live
--              row of its id, when that row names existing ones;
--           c. an element that still names a missing book or file loses them (the invariant holds after this file).
--           In a and c the element keeps the stored hash of the row, so it no longer matches the element: a retry of
--           that operation answers 409 operation_conflict once. Production had no such row or element.
--           A changed card gets a new updated_at, so the devices pull it.
--        3. DROP TABLE public.vocabulary_reviews, public.vocabulary_examples.
-- Why:   a fact is stored once (#1783). No code names the tables since PR #1787.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api does not name the tables, so the deploy window is safe. On 2026-12-03 every
--        example row on production was in an array, and no element named a missing book. The Api counts this file
--        for readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0027_drop_vocabulary_reviews_and_examples.down.sql recreates both tables as 0026 left them.
--        vocabulary_examples comes back filled from the arrays. vocabulary_reviews comes back EMPTY: the answer history
--        comes back only from a backup taken before this ran.

-- 2a. Rows in no array. A book or file that is gone is left out.
WITH in_arrays AS (
    SELECT (e->>'id')::uuid AS id FROM public.vocabulary_words, jsonb_array_elements(examples) e
), missing AS (
    SELECT t.user_id, t.word_id, jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'id', t.id, 'operationId', t.operation_id, 'payloadSha256', t.payload_sha256,
               'bookId', b.id, 'fileId', f.id, 'chapterKey', CASE WHEN b.id IS NOT NULL THEN t.chapter_key END,
               'bookTitle', t.book_title, 'sentence', t.sentence, 'contextualTranslation', t.contextual_translation,
               'createdAt', t.created_at))) AS items
    FROM public.vocabulary_examples t
    JOIN public.vocabulary_words w ON w.user_id = t.user_id AND w.id = t.word_id
    LEFT JOIN public.books b ON b.user_id = t.user_id AND b.id = t.book_id
    LEFT JOIN public.book_files f ON f.user_id = t.user_id AND f.book_id = b.id AND f.id = t.file_id
    WHERE t.deleted_at IS NULL
      AND t.id NOT IN (SELECT id FROM in_arrays)
      AND NOT EXISTS (SELECT FROM jsonb_array_elements(w.examples) e WHERE (e->>'operationId')::uuid = t.operation_id)
    GROUP BY t.user_id, t.word_id
)
UPDATE public.vocabulary_words w SET updated_at = now(), examples = (
    SELECT jsonb_agg(e ORDER BY (e->>'createdAt')::timestamptz, (e->>'id')::uuid) FROM jsonb_array_elements(w.examples || m.items) e)
FROM missing m
WHERE m.user_id = w.user_id AND m.word_id = w.id;

-- 2b. Elements that name a missing book or file, repaired from the row of their id.
WITH fix AS (
    SELECT w.user_id, w.id AS word_id, t.id, t.book_id, t.file_id, t.chapter_key, t.payload_sha256
    FROM public.vocabulary_words w, jsonb_array_elements(w.examples) x(e), public.vocabulary_examples t
    WHERE t.id = (x.e->>'id')::uuid AND t.deleted_at IS NULL
      AND ((x.e ? 'bookId' AND NOT EXISTS (SELECT FROM public.books b WHERE b.user_id = w.user_id AND b.id = (x.e->>'bookId')::uuid))
        OR (x.e ? 'fileId' AND NOT EXISTS (SELECT FROM public.book_files f WHERE f.user_id = w.user_id
                                              AND f.book_id = (x.e->>'bookId')::uuid AND f.id = (x.e->>'fileId')::uuid)))
      AND EXISTS (SELECT FROM public.books b WHERE b.user_id = w.user_id AND b.id = t.book_id)
      AND (t.file_id IS NULL OR EXISTS (SELECT FROM public.book_files f WHERE f.user_id = w.user_id AND f.book_id = t.book_id AND f.id = t.file_id))
)
UPDATE public.vocabulary_words w SET updated_at = now(), examples = (
    SELECT jsonb_agg(CASE WHEN f.id IS NULL THEN x.e
                          ELSE (x.e - 'bookId' - 'fileId' - 'chapterKey') || jsonb_strip_nulls(jsonb_build_object(
                              'bookId', f.book_id, 'fileId', f.file_id, 'chapterKey', f.chapter_key, 'payloadSha256', f.payload_sha256))
                     END ORDER BY x.o)
    FROM jsonb_array_elements(w.examples) WITH ORDINALITY AS x(e, o)
    LEFT JOIN fix f ON f.word_id = w.id AND f.id = (x.e->>'id')::uuid)
WHERE (w.user_id, w.id) IN (SELECT user_id, word_id FROM fix);

-- 2c. What still names a missing book or file loses it (a missing book takes its file and chapter key with it).
UPDATE public.vocabulary_words w SET updated_at = now(), examples = (
    SELECT jsonb_agg(CASE
               WHEN x.e ? 'bookId' AND NOT EXISTS (SELECT FROM public.books b WHERE b.user_id = w.user_id AND b.id = (x.e->>'bookId')::uuid)
                   THEN x.e - 'bookId' - 'fileId' - 'chapterKey'
               WHEN x.e ? 'fileId' AND NOT EXISTS (SELECT FROM public.book_files f WHERE f.user_id = w.user_id
                                                     AND f.book_id = (x.e->>'bookId')::uuid AND f.id = (x.e->>'fileId')::uuid)
                   THEN x.e - 'fileId'
               ELSE x.e END ORDER BY x.o)
    FROM jsonb_array_elements(w.examples) WITH ORDINALITY AS x(e, o))
WHERE EXISTS (SELECT FROM jsonb_array_elements(w.examples) e
              WHERE (e ? 'bookId' AND NOT EXISTS (SELECT FROM public.books b WHERE b.user_id = w.user_id AND b.id = (e->>'bookId')::uuid))
                 OR (e ? 'fileId' AND NOT EXISTS (SELECT FROM public.book_files f WHERE f.user_id = w.user_id
                                                    AND f.book_id = (e->>'bookId')::uuid AND f.id = (e->>'fileId')::uuid)));

-- 3. The tables.
DROP TABLE public.vocabulary_reviews;
DROP TABLE public.vocabulary_examples;
