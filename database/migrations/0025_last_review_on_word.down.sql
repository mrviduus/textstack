-- Undoes 0025_last_review_on_word: the three columns go, and the table comment of 0000 comes back. Every answer the
-- new code applied is missing from vocabulary_reviews (the old code reads it only for a replay, so such an answer
-- replayed after a rollback is applied again).
ALTER TABLE public.vocabulary_words
    DROP COLUMN last_review_operation_ids,
    DROP COLUMN last_review_sha256,
    DROP COLUMN last_review_stage_before;
COMMENT ON TABLE public.vocabulary_reviews IS
    'Vocabulary. One review answer for one card; append-only.';
