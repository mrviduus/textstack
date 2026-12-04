-- 0025_last_review_on_word — a card keeps its last 20 answers' ids, for a safe replay (#1783 S2)
--
-- What:  ALTER TABLE public.vocabulary_words ADD last_review_operation_ids uuid[] (the card's last 20 answers, the
--        newest first; empty until the first answer), and last_review_sha256 text and last_review_stage_before
--        integer of the newest one. Then fill them from the vocabulary_reviews rows of each card.
-- Why:   vocabulary_reviews only answers a replay; the totals no longer come from it (owner decision 2026-12-03).
--        A retry of any of the last 20 answers is a replay (owner decision 2026-12-03, after the review of this slice:
--        a stage check missed retries of answers that keep the stage). The table drops in S3.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Hash:  the backfill copies the stored payload_sha256, which includes the word id. Since this slice the API hashes
--        an answer without it (a merge moves answers to another card). So a retry, after the deploy, of a card's
--        newest answer from before it answers 409 operation_conflict once. Accepted: such a retry is rare.
-- Compatibility: new columns with a default. The running Api still writes vocabulary_reviews in the deploy window
--        and does not set the columns; S3 adds those answers before it drops the table. Accepted: a retry of such an
--        answer between the deploy and S3 is applied again (the window is seconds). The Api counts this file
--        for readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0025_last_review_on_word.down.sql drops the three columns. vocabulary_reviews still holds every answer up
--        to this migration.

ALTER TABLE public.vocabulary_words
    ADD COLUMN last_review_operation_ids uuid[] NOT NULL DEFAULT '{}',
    ADD COLUMN last_review_sha256 text,
    ADD COLUMN last_review_stage_before integer,
    ADD CONSTRAINT ck_vocabulary_words_last_review CHECK (
        cardinality(last_review_operation_ids) <= 20
        AND (cardinality(last_review_operation_ids) = 0) = (last_review_sha256 IS NULL)
        AND (last_review_sha256 IS NULL) = (last_review_stage_before IS NULL)),
    ADD CONSTRAINT ck_vocabulary_words_last_review_sha256 CHECK (last_review_sha256 ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT ck_vocabulary_words_last_review_stage_before CHECK (last_review_stage_before >= 0);

UPDATE public.vocabulary_words w SET
    last_review_operation_ids = r.ids,
    last_review_sha256 = r.sha,
    last_review_stage_before = r.stage_before
FROM (
    SELECT user_id, word_id,
           (array_agg(operation_id ORDER BY created_at DESC, id DESC))[1:20] AS ids,
           (array_agg(payload_sha256 ORDER BY created_at DESC, id DESC))[1] AS sha,
           (array_agg(stage_before ORDER BY created_at DESC, id DESC))[1] AS stage_before
    FROM public.vocabulary_reviews
    GROUP BY user_id, word_id
) r
WHERE r.user_id = w.user_id AND r.word_id = w.id;

COMMENT ON TABLE public.vocabulary_reviews IS
    'Vocabulary. Not used: a card keeps its last answers in vocabulary_words.last_review_* since 0025. Drops in S3.';
