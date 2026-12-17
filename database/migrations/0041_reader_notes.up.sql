-- 0041_reader_notes — the reader writes personal notes into book_insight (#1959)
--
-- What:  ck_book_insight_source allows 'reader' too. The unique index gets source: one insight of the
--        assistant and one note of the reader for each book and chapter (the whole book: chapter_slug NULL).
-- Why:   a personal note is a book insight with source 'reader'. Without source in the index, a note of the
--        reader replaces the insight of the assistant on the same chapter, and the other way round.
-- Issue: https://github.com/mrviduus/textstack/issues/1959
-- Compatibility: the running Api writes source 'mcp' only, with the conflict target (user_id, book_id,
--        chapter_slug). The new index has no such columns, so the old Api's upsert fails until the new Api
--        is up (seconds: migrator, then Api, in one deploy). A rollback of the code needs
--        `make migrate-down V=40` first, or the old Api's save_insight fails.
-- Down:  0041_reader_notes.down.sql deletes the notes of the reader, then puts back the old check and index.

ALTER TABLE assistant.book_insight
    DROP CONSTRAINT ck_book_insight_source,
    ADD CONSTRAINT ck_book_insight_source CHECK (source IN ('mcp', 'reader'));

DROP INDEX assistant.ix_book_insight_user_id_book_id_chapter_slug;
CREATE UNIQUE INDEX ix_book_insight_user_id_book_id_source_chapter_slug
    ON assistant.book_insight (user_id, book_id, source, chapter_slug) NULLS NOT DISTINCT;

COMMENT ON TABLE assistant.book_insight IS
    'Discussion. A conclusion about a book or chapter: of the assistant (mcp) or a note of the reader (reader); one per book, chapter and source.';
