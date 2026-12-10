-- 0038_book_description_checked — one look in Open Library for a book with no description (#1877)
--
-- What:  reading.books gets description_checked_at (timestamptz, NULL by default): when the Worker took the book
--        for its one look in Open Library. NULL: not looked up yet.
-- Why:   a book whose file has no description gets one from Open Library, on a strict match of the full title and
--        the author. Each book is asked once: a book with no match is never asked again. "Extend tables first":
--        a column of the book, not a new table.
-- Issue: https://github.com/mrviduus/textstack/issues/1877
-- Compatibility: a new nullable column; the running Api and Worker do not name it.
-- Down:  0038_book_description_checked.down.sql drops the column. The Worker then looks up every book again.

ALTER TABLE reading.books ADD COLUMN description_checked_at timestamptz;

COMMENT ON COLUMN reading.books.description_checked_at IS
    'When the Worker took the book for its one look in Open Library for a description (#1877). NULL: not yet.';
