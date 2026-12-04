-- Undoes 0026_examples_in_word: the arrays become table rows again, the provenance FKs, the answers' key and the 0000
-- comment come back, and the column goes.
-- 1. An element replaces the row of its id. A row with no element (one the old Api wrote or moved in the deploy window) stays.
DELETE FROM public.vocabulary_examples
WHERE id IN (SELECT (e->>'id')::uuid FROM public.vocabulary_words w, jsonb_array_elements(w.examples) e);

-- 2. Since 0026 an operation id is unique per card only. The table's key is per reader: a second use gets a new id.
INSERT INTO public.vocabulary_examples (id, user_id, word_id, book_id, file_id, chapter_key, book_title, sentence,
                                        contextual_translation, operation_id, payload_sha256, created_at)
SELECT x.id, w.user_id, w.id, x."bookId", x."fileId", x."chapterKey", x."bookTitle", x.sentence, x."contextualTranslation",
       CASE WHEN row_number() OVER (PARTITION BY w.user_id, x."operationId" ORDER BY x."createdAt", x.id) > 1
              OR EXISTS (SELECT FROM public.vocabulary_examples t WHERE t.user_id = w.user_id AND t.operation_id = x."operationId")
            THEN gen_random_uuid() ELSE x."operationId" END,
       x."payloadSha256", x."createdAt"
FROM public.vocabulary_words w,
     jsonb_to_recordset(w.examples) AS x(id uuid, "operationId" uuid, "payloadSha256" text, "bookId" uuid, "fileId" uuid,
                                         "chapterKey" text, "bookTitle" text, sentence text, "contextualTranslation" text,
                                         "createdAt" timestamptz);

-- 3. A window row that a merge of the new code did not repoint names a deleted book or file: its provenance goes.
UPDATE public.vocabulary_examples t SET book_id = NULL, file_id = NULL, chapter_key = NULL
WHERE t.book_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.books b WHERE b.user_id = t.user_id AND b.id = t.book_id);
UPDATE public.vocabulary_examples t SET file_id = NULL
WHERE t.file_id IS NOT NULL
  AND NOT EXISTS (SELECT FROM public.book_files f WHERE f.user_id = t.user_id AND f.book_id = t.book_id AND f.id = t.file_id);

ALTER TABLE public.vocabulary_examples
    ADD CONSTRAINT fk_vocabulary_examples_books_user_id_book_id FOREIGN KEY (user_id, book_id)
        REFERENCES public.books (user_id, id) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
    ADD CONSTRAINT fk_vocabulary_examples_book_files_user_id_book_id_file_id FOREIGN KEY (user_id, book_id, file_id)
        REFERENCES public.book_files (user_id, book_id, id) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;

-- 4. The answers' key: a merge of the new code may have moved two answers of one operation onto one reader. The newest stays.
DELETE FROM public.vocabulary_reviews r
WHERE EXISTS (SELECT FROM public.vocabulary_reviews n WHERE n.user_id = r.user_id AND n.operation_id = r.operation_id
                AND (n.created_at, n.id) > (r.created_at, r.id));
ALTER TABLE public.vocabulary_reviews
    ADD CONSTRAINT ak_vocabulary_reviews_user_id_operation_id UNIQUE (user_id, operation_id);

COMMENT ON TABLE public.vocabulary_examples IS
    'Vocabulary. A source sentence (and contextual translation) for one card.';

COMMENT ON TABLE public.vocabulary_reviews IS
    'Vocabulary. Not used: a card keeps its last answers in vocabulary_words.last_review_* since 0025. Drops in S3.';

ALTER TABLE public.vocabulary_words DROP COLUMN examples;
