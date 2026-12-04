-- 0027_drop_vocabulary_reviews_and_examples — the two vocabulary tables go; a card keeps its last answers (0025) and
-- its examples (0026) in its own row (#1783 S4)
--
-- What:  1. A final sync of vocabulary_reviews: the operation ids of the answers that the old Api wrote in the deploy
--           window of 0025 (created_at later than 0025 ran) join the card's last_review_operation_ids. They go after
--           the ids that no table row has (the newer code's answers) and before the older ones, at most 20 in all.
--           Only a card with no newer answer takes the hash and the stage before of its newest window answer.
--        2. A final sync of vocabulary_examples. In the deploy window of 0026 the old Api wrote the table, and its
--           merge moved and repointed the table's rows, not the arrays. So:
--           a. a live row whose id is in no array joins its card's array, unless the card has its operation;
--           b. an element that names a missing book or file takes the book, file, chapter key and hash of the live
--              row of its id, when that row names existing ones;
--           c. an element that still names a missing book or file loses them (the invariant holds after this file).
--           A changed card gets a new updated_at, so the devices pull it.
--        3. DROP TABLE public.vocabulary_reviews, public.vocabulary_examples.
-- Why:   a fact is stored once (#1783). No code names the tables since PR #1787.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api does not name the tables, so the deploy window is safe. On 2026-12-04 production
--        had no window answers, and every example row was in an array with an existing book. The Api counts this file
--        for readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0027_drop_vocabulary_reviews_and_examples.down.sql recreates both tables as 0026 left them.
--        vocabulary_examples comes back filled from the arrays. vocabulary_reviews comes back EMPTY: the answer history
--        comes back only from a backup taken before this ran.

-- 1. The answers of the window of 0025.
WITH late AS (
    SELECT r.user_id, r.word_id, array_agg(r.operation_id ORDER BY r.created_at DESC, r.id DESC) AS ids,
           (array_agg(r.payload_sha256 ORDER BY r.created_at DESC, r.id DESC))[1] AS sha,
           (array_agg(r.stage_before ORDER BY r.created_at DESC, r.id DESC))[1] AS stage_before
    FROM public.vocabulary_reviews r
    JOIN public.vocabulary_words w ON w.user_id = r.user_id AND w.id = r.word_id
    WHERE r.created_at > (SELECT applied_at FROM public.schema_migrations WHERE version = 25)
      AND r.operation_id <> ALL (w.last_review_operation_ids)
    GROUP BY r.user_id, r.word_id
), split AS (
    SELECT w.user_id, w.id, l.ids AS late_ids, l.sha, l.stage_before,
           ARRAY(SELECT i FROM unnest(w.last_review_operation_ids) WITH ORDINALITY AS u(i, o)
                 WHERE NOT EXISTS (SELECT FROM public.vocabulary_reviews r WHERE r.operation_id = u.i) ORDER BY o) AS newer,
           ARRAY(SELECT i FROM unnest(w.last_review_operation_ids) WITH ORDINALITY AS u(i, o)
                 WHERE EXISTS (SELECT FROM public.vocabulary_reviews r WHERE r.operation_id = u.i) ORDER BY o) AS older
    FROM public.vocabulary_words w
    JOIN late l ON l.user_id = w.user_id AND l.word_id = w.id
)
UPDATE public.vocabulary_words w SET
    last_review_operation_ids = (s.newer || s.late_ids || s.older)[1:20],
    last_review_sha256 = CASE WHEN cardinality(s.newer) = 0 THEN s.sha ELSE w.last_review_sha256 END,
    last_review_stage_before = CASE WHEN cardinality(s.newer) = 0 THEN s.stage_before ELSE w.last_review_stage_before END
FROM split s
WHERE s.user_id = w.user_id AND s.id = w.id;


-- 2a. Rows in no array. A book or file that is gone is left out.
WITH missing AS (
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
      AND NOT EXISTS (SELECT FROM public.vocabulary_words o, jsonb_array_elements(o.examples) e WHERE (e->>'id')::uuid = t.id)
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
