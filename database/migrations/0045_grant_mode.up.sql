-- 0045_grant_mode — what a friend sees of a shared book: the book only, or the owner's materials too (ADR-036)
--
-- What:  ALTER TABLE reading.books ADD grant_mode text, nullable, and a CHECK: 'book' or 'together', on a grant only.
-- Why:   "Read together" opens the owner's highlights, notes, insights and flashcards of one book to one friend.
-- Compatibility: a new nullable column, NULL on every row, and NULL means "book only". No existing friend sees more
--        after the migration. The running Api does not name it, so the deploy window is safe.
-- Down:  0045_grant_mode.down.sql drops the column: every grant is "book only" again.

ALTER TABLE reading.books ADD COLUMN grant_mode text;
ALTER TABLE reading.books ADD CONSTRAINT ck_books_grant_mode
    CHECK (grant_mode IS NULL OR (grant_mode IN ('book', 'together') AND origin->>'kind' IS NOT DISTINCT FROM 'grant'));

COMMENT ON COLUMN reading.books.grant_mode IS
    'On a grant (the friend''s row): together = the friend also reads the owner''s materials of the book. Null or book: the book only. A revoke clears it.';
