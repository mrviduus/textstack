-- Undoes 0035_table_comments: the five old comments come back.

COMMENT ON TABLE identity.sessions IS
    'Identity. A credential of a user: a reader or admin session (refresh token), an MCP connect key or an MCP OAuth grant (ADR-038).';
COMMENT ON TABLE reading.books IS
    'Library. A library entry of one user: an upload, a clip, or a catalog book with no file yet. Removal sets removed_at.';
COMMENT ON TABLE reading.book_files IS
    'Library. One exact file version (epub, pdf or html clip) of a book; at most one is current.';
COMMENT ON TABLE reading.annotations IS
    'Annotations. A highlight with an optional note, or an unanchored quotation; soft-deleted (deleted_at).';
COMMENT ON TABLE words.vocabulary_words IS
    'Vocabulary. One learning card per user, language and word_key, with its review schedule; soft-deleted (deleted_at).';
