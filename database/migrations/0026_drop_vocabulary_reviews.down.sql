-- Undoes 0026_drop_vocabulary_reviews: the table comes back as 0000, 0001 and 0025 left it, EMPTY. The answer history
-- comes back only from a backup taken before 0026 ran. The 0025 code does not read the table.
CREATE TABLE public.vocabulary_reviews (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    word_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    payload_sha256 text NOT NULL,
    -- No CHECK: the clients own the review styles, so pinning them here makes a UI change a migration.
    review_mode text NOT NULL,
    is_correct boolean NOT NULL,
    response_time_ms integer,
    stage_before integer NOT NULL,
    stage_after integer NOT NULL,
    client_recorded_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_vocabulary_reviews PRIMARY KEY (id),
    CONSTRAINT ak_vocabulary_reviews_user_id_operation_id UNIQUE (user_id, operation_id),
    CONSTRAINT ck_vocabulary_reviews_payload_sha256 CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_vocabulary_reviews_review_mode CHECK (btrim(review_mode) <> ''),
    CONSTRAINT ck_vocabulary_reviews_response_time_ms CHECK (response_time_ms >= 0),
    CONSTRAINT ck_vocabulary_reviews_stage_before CHECK (stage_before >= 0),
    CONSTRAINT ck_vocabulary_reviews_stage_after CHECK (stage_after >= 0),
    CONSTRAINT fk_vocabulary_reviews_vocabulary_words_user_id_word_id FOREIGN KEY (user_id, word_id)
        REFERENCES public.vocabulary_words (user_id, id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX ix_vocabulary_reviews_user_id_word_id_created_at_id ON public.vocabulary_reviews (user_id, word_id, created_at, id);
COMMENT ON TABLE public.vocabulary_reviews IS
    'Vocabulary. Not used: a card keeps its last answers in vocabulary_words.last_review_* since 0025. Drops in S3.';
