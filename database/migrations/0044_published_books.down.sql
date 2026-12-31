-- 0044_published_books down: every book is private again; which ones were public goes with the column.
ALTER TABLE reading.books DROP COLUMN published_at;
