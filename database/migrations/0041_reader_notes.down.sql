-- Undoes 0041_reader_notes. The notes of the reader are deleted: the old index allows one row per chapter.
DELETE FROM assistant.book_insight WHERE source = 'reader';

DROP INDEX assistant.ix_book_insight_user_id_book_id_source_chapter_slug;
CREATE UNIQUE INDEX ix_book_insight_user_id_book_id_chapter_slug
    ON assistant.book_insight (user_id, book_id, chapter_slug) NULLS NOT DISTINCT;

ALTER TABLE assistant.book_insight
    DROP CONSTRAINT ck_book_insight_source,
    ADD CONSTRAINT ck_book_insight_source CHECK (source IN ('mcp'));

COMMENT ON TABLE assistant.book_insight IS
    'Discussion. An assistant conclusion about a book or chapter; one per book and chapter.';
