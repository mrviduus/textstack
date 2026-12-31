-- 0044_published_books — a reader shows a book on their public profile (ADR-041)
--
-- What:  ALTER TABLE reading.books ADD published_at timestamptz, nullable, and a CHECK: a friend's book (a grant) is
--        never published.
-- Why:   the public profile lists the books that the reader published. A profile is public while it has one.
-- Compatibility: a new nullable column, NULL on every row, so nothing is public after the migration. The running Api
--        does not name it, so the deploy window is safe.
-- Down:  0044_published_books.down.sql drops the column: every book is private again, and which ones were public is lost.

ALTER TABLE reading.books ADD COLUMN published_at timestamptz;
ALTER TABLE reading.books ADD CONSTRAINT ck_books_published_at
    CHECK (published_at IS NULL OR origin->>'kind' IS DISTINCT FROM 'grant');

COMMENT ON COLUMN reading.books.published_at IS
    'When the reader put the book on their public profile (title, author and cover only). Null: private. A removal clears it.';
