-- Undoes 0038_book_description_checked: the books lose the mark of their one look in Open Library.

ALTER TABLE reading.books DROP COLUMN description_checked_at;
