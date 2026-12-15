-- 0039_finished_backfill — a book read to its last pages is finished (#1901)
--
-- What:  a reading state with no completion and a place at 95% or more of the book (book_fraction) gets
--        completed_at: the time of its last write. A state the reader reset ("Mark as unread", reset_revision set)
--        stays as it is. Its revision goes up, so a client with the old state reads it again.
-- Why:   from now on the reading screen finishes a book at the end of its main text, as on a Kindle, and every
--        screen reads only completed_at. Before, the library counted 95% as finished and the rest did not. This
--        keeps the books that the library showed as finished.
-- Issue: https://github.com/mrviduus/textstack/issues/1901
-- Compatibility: data only; the running Api reads and writes completed_at already.
-- Down:  0039_finished_backfill.down.sql changes nothing: the rows this sets are not told apart from the others.
--        "Mark as unread" undoes one book.

UPDATE reading.reading_state
SET completed_at = updated_at, updated_at = now(), revision = revision + 1
WHERE completed_at IS NULL AND book_fraction >= 0.95 AND reset_revision IS NULL;
