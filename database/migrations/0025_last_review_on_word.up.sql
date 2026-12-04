-- 0025_last_review_on_word — a card keeps its last answer, for a safe replay (#1783 S2)
--
-- What:  ALTER TABLE public.vocabulary_words ADD last_review_operation_id uuid, last_review_sha256 text and
--        last_review_stage_before integer, all nullable, set together (a CHECK). Then fill them from the newest
--        vocabulary_reviews row of each card.
-- Why:   vocabulary_reviews only answers a replay; the totals no longer come from it (owner decision 2026-12-03).
--        A replay of the last answer is told by its operation id and payload hash; an older answer is caught by
--        the client's expectedStage. The table drops in S3.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Hash:  the backfill copies the stored payload_sha256, which includes the word id. Since this slice the API hashes
--        an answer without it (a merge moves the last answer to another card). So a retry, after the deploy, of an
--        answer sent before it answers 409 operation_conflict once. Accepted: such a retry is rare.
-- Compatibility: new nullable columns. The running Api still writes vocabulary_reviews in the deploy window and
--        does not set the columns; S3 sets them again from the newer reviews before it drops the table. The Api
--        counts this file for readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0025_last_review_on_word.down.sql drops the three columns. vocabulary_reviews still holds every answer.

ALTER TABLE public.vocabulary_words
    ADD COLUMN last_review_operation_id uuid,
    ADD COLUMN last_review_sha256 text,
    ADD COLUMN last_review_stage_before integer,
    ADD CONSTRAINT ck_vocabulary_words_last_review CHECK (
        (last_review_operation_id IS NULL) = (last_review_sha256 IS NULL)
        AND (last_review_operation_id IS NULL) = (last_review_stage_before IS NULL)),
    ADD CONSTRAINT ck_vocabulary_words_last_review_sha256 CHECK (last_review_sha256 ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT ck_vocabulary_words_last_review_stage_before CHECK (last_review_stage_before >= 0);

UPDATE public.vocabulary_words w SET
    last_review_operation_id = r.operation_id,
    last_review_sha256 = r.payload_sha256,
    last_review_stage_before = r.stage_before
FROM (
    SELECT DISTINCT ON (user_id, word_id) user_id, word_id, operation_id, payload_sha256, stage_before
    FROM public.vocabulary_reviews
    ORDER BY user_id, word_id, created_at DESC, id DESC
) r
WHERE r.user_id = w.user_id AND r.word_id = w.id;

COMMENT ON TABLE public.vocabulary_reviews IS
    'Vocabulary. Not used: a card keeps its last answer in vocabulary_words.last_review_* since 0025. Drops in S3.';
