-- Undoes 0038_book_description_checked: the books lose the time of their look in Open Library.

DROP INDEX reading.ix_books_description_lookup;
ALTER TABLE reading.books DROP COLUMN description_lookup_at;
