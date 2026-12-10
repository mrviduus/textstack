-- Undoes 0037_book_title_key: the readers on a book card can no longer match by the soft key.

DROP INDEX reading.ix_books_title_key;
ALTER TABLE reading.books DROP COLUMN title_key;
