-- 0035_table_comments — five table comments say what the tables hold now
--
-- What:  COMMENT ON TABLE for identity.sessions (the device-flow sign-in, 0031), reading.books (no code writes a
--        catalog book; a grant since 0020), reading.book_files (7 formats since 0005), reading.annotations (a
--        bookmark) and words.vocabulary_words (the glossary word "word", not "card").
-- Why:   a table comment is the schema's own documentation; these five were stale.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: comments only. No row or column changes; the running Api is not affected. The Api counts this
--        file for readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0035_table_comments.down.sql puts the old comments back.

COMMENT ON TABLE identity.sessions IS
    'Identity. A credential of a user (ADR-038), by kind: a reader or admin sign-in (refresh token), a key (mcp_key) or an assistant connection by OAuth (mcp_oauth). A device-flow sign-in is a reader row with status pending, then approved and active, or denied.';
COMMENT ON TABLE reading.books IS
    'Library. A book in one user''s library: an upload, a clip, or a grant (a friend''s book, origin.kind = grant). Removal sets removed_at.';
COMMENT ON TABLE reading.book_files IS
    'Library. One exact file of a book (epub, pdf, fb2, mobi, azw3, cbz, or html for a clip); at most one is current.';
COMMENT ON TABLE reading.annotations IS
    'Annotations. A highlight with an optional note, a bookmark (color = ''bookmark''), or an unanchored quotation; soft-deleted (deleted_at).';
COMMENT ON TABLE words.vocabulary_words IS
    'Vocabulary. One word per user, language and word_key, with its review schedule; soft-deleted (deleted_at).';
