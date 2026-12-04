-- Undoes 0027_drop_vocabulary_reviews_and_examples: both tables come back as 0026 left them (no provenance FKs on the
-- examples, no unique key on the answers). vocabulary_examples is filled from the arrays; vocabulary_reviews is EMPTY
-- (the answer history comes back only from a backup taken before 0027 ran). The 0026 code reads neither table.
CREATE TABLE public.vocabulary_examples (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    word_id uuid NOT NULL,
    book_id uuid,
    file_id uuid,
    -- A resource key within the file, when known; not a database chapter id.
    chapter_key text,
    -- Snapshot, so the example keeps its source even when it never was a library book.
    book_title text,
    sentence text NOT NULL,
    contextual_translation text,
    operation_id uuid NOT NULL,
    payload_sha256 text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz,
    CONSTRAINT pk_vocabulary_examples PRIMARY KEY (id),
    CONSTRAINT ak_vocabulary_examples_user_id_operation_id UNIQUE (user_id, operation_id),
    CONSTRAINT ck_vocabulary_examples_sentence CHECK (btrim(sentence) <> ''),
    CONSTRAINT ck_vocabulary_examples_payload_sha256 CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_vocabulary_examples_file_book CHECK (file_id IS NULL OR book_id IS NOT NULL),
    CONSTRAINT ck_vocabulary_examples_chapter_key CHECK (chapter_key IS NULL OR (book_id IS NOT NULL AND btrim(chapter_key) <> '')),
    CONSTRAINT fk_vocabulary_examples_vocabulary_words_user_id_word_id FOREIGN KEY (user_id, word_id)
        REFERENCES public.vocabulary_words (user_id, id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX ix_vocabulary_examples_user_id_word_id_created_at_id ON public.vocabulary_examples (user_id, word_id, created_at, id);
CREATE INDEX ix_vocabulary_examples_user_id_book_id ON public.vocabulary_examples (user_id, book_id) WHERE book_id IS NOT NULL;
CREATE INDEX ix_vocabulary_examples_user_id_book_id_file_id ON public.vocabulary_examples (user_id, book_id, file_id) WHERE file_id IS NOT NULL;
COMMENT ON TABLE public.vocabulary_examples IS
    'Vocabulary. Not used: a card keeps its examples in vocabulary_words.examples since 0026. Drops in S4.';

-- An operation id is unique per card in the arrays; the table's key is per reader: a second use gets a new id.
INSERT INTO public.vocabulary_examples (id, user_id, word_id, book_id, file_id, chapter_key, book_title, sentence,
                                        contextual_translation, operation_id, payload_sha256, created_at)
SELECT x.id, w.user_id, w.id, x."bookId", x."fileId", x."chapterKey", x."bookTitle", x.sentence, x."contextualTranslation",
       CASE WHEN row_number() OVER (PARTITION BY w.user_id, x."operationId" ORDER BY x."createdAt", x.id) > 1
            THEN gen_random_uuid() ELSE x."operationId" END,
       x."payloadSha256", x."createdAt"
FROM public.vocabulary_words w,
     jsonb_to_recordset(w.examples) AS x(id uuid, "operationId" uuid, "payloadSha256" text, "bookId" uuid, "fileId" uuid,
                                         "chapterKey" text, "bookTitle" text, sentence text, "contextualTranslation" text,
                                         "createdAt" timestamptz);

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
    'Vocabulary. Not used: a card keeps its last answers in vocabulary_words.last_review_* since 0025. Drops in S4.';
