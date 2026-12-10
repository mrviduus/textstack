-- 0038_book_description_checked — the look in Open Library for a book with no description (#1877)
--
-- What:  reading.books gets description_lookup_at (timestamptz, NULL by default): when the Worker may look the book
--        up in Open Library next. NULL: never looked at. A claim sets it one hour ahead (a lease: a run that stops or
--        fails gives the book back by itself). 'infinity': looked up, with an answer or with no match; never again.
-- Why:   a book whose file has no description gets one from Open Library, on a strict match of the full title and
--        the author. "Extend tables first": a column of the book, not a new table.
-- Issue: https://github.com/mrviduus/textstack/issues/1877
-- Compatibility: a new nullable column; the running Api and Worker do not name it.
-- Down:  0038_book_description_checked.down.sql drops the index and the column. The Worker then looks up every book
--        again.

ALTER TABLE reading.books ADD COLUMN description_lookup_at timestamptz;

-- The Worker's claim each minute: the uploads with an author and no description that may be looked up, the newest
-- first. The same filter as the claim, so the index holds only the books still to look up.
CREATE INDEX ix_books_description_lookup ON reading.books (created_at DESC)
    WHERE removed_at IS NULL AND description_lookup_at IS DISTINCT FROM 'infinity'
      AND coalesce(btrim(description), '') = '' AND origin->>'kind' = 'upload' AND coalesce(btrim(author), '') <> '';

COMMENT ON COLUMN reading.books.description_lookup_at IS
    'When the Worker may look the book up in Open Library for a description next (#1877). NULL: never looked at; infinity: done.';
