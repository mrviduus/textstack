-- Undoes 0022_drop_review_json: the column comes back NULL, with its CHECK of 0001 and the comment of 0000.
ALTER TABLE public.book_insight ADD COLUMN review_json jsonb;
ALTER TABLE public.book_insight
    ADD CONSTRAINT ck_book_insight_review_chapter CHECK (review_json IS NULL OR chapter_slug IS NOT NULL);
COMMENT ON TABLE public.book_insight IS
    'Discussion. An assistant conclusion about a book or chapter, or a chapter review (ADR-016); one per book and chapter.';
