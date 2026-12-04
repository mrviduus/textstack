-- 0026_drop_vocabulary_reviews — the answers table goes; a card keeps its last answers since 0025 (#1783 S3)
--
-- What:  1. A final sync: the operation ids of answers that the old Api wrote in the deploy window of 0025
--           (created_at later than 0025 ran) and that the card does not list yet join the card's
--           last_review_operation_ids. They go after the answers of the new code (those came later) and before
--           the older ones, at most 20 in all. Only a card with no answer of the new code takes the hash and the
--           stage before of its newest window answer.
--        2. DROP TABLE public.vocabulary_reviews.
-- Why:   the answer history is not kept (owner decision 2026-12-03). No code names the table since PR #1786.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api does not name the table, so the deploy window is safe. An "answer of the new
--        code" is an id that no vocabulary_reviews row has. On 2026-12-04 production had no window answers, so the
--        sync changes nothing there. The Api counts this file for readiness, so /me/v2 answers 503 until it is
--        applied; compose runs the migrator first.
-- Down:  0026_drop_vocabulary_reviews.down.sql recreates the table EMPTY: the answer history comes back only from
--        a backup taken before this ran.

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

DROP TABLE public.vocabulary_reviews;
