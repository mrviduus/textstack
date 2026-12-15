-- 0040_description_lookup_again — the books with no match in Open Library are looked up once more (#1917)
--
-- What:  a book that the Worker looked up with no answer (description_lookup_at 'infinity', still no description)
--        gets description_lookup_at NULL again. The Worker looks it up once more, with the looser second look of
--        #1917: the title without a subtitle that names no number, and author names without punctuation.
-- Why:   the first look (#1877) took only a strict match of the full title. Many books got no description.
-- Issue: https://github.com/mrviduus/textstack/issues/1917
-- Compatibility: data only. The running Worker claims these rows again, with the rule it has.
-- Known: a reader who cleared a description before this (rare: the edit is new in #1917) can get one from Open
--        Library again. From #1917 on, a reader's change marks the book as looked up.
-- Down:  0040_description_lookup_again.down.sql changes nothing: a book looked up again has its answer.

UPDATE reading.books
SET description_lookup_at = NULL
WHERE description_lookup_at = 'infinity' AND coalesce(btrim(description), '') = '';
