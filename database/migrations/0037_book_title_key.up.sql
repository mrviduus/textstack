-- 0037_book_title_key — a soft key of a book title, for the readers on a book card (#1875)
--
-- What:  reading.books gets title_key, a generated column: the title in lowercase, with one kind of dash, quote and
--        space, and without the subtitle after the first ":". An index on it, for the live books.
-- Why:   the readers on an Open Library card matched the exact title. "System Design Interview – An Insider's Guide:
--        Volume 2" never matched the Open Library work "System Design Interview – An Insider's Guide".
--        TextStack.Search.Domain.TitleKey makes the same key in C#; a Persistence test keeps the two equal.
-- Issue: https://github.com/mrviduus/textstack/issues/1875
-- Compatibility: a new generated column; the running Api does not name it. The ADD rewrites reading.books once.
-- Down:  0037_book_title_key.down.sql drops the column and its index.

-- translate(): en dash, em dash, hyphen, non-breaking hyphen, figure dash, horizontal bar, minus → "-";
-- the single quotes and the backtick → "'"; the double quotes → '"'; the no-break space → " ".
-- The spaces are an explicit class, not \s: .NET and PostgreSQL disagree on what \s matches.
ALTER TABLE reading.books ADD COLUMN title_key text GENERATED ALWAYS AS (
    coalesce(
        nullif(btrim(regexp_replace(split_part(
            translate(lower(title), U&'\2013\2014\2010\2011\2012\2015\2212\2018\2019\02BC\0060\201C\201D\201E\00A0',
                                    '-------''''''''""" '),
            ':', 1), '[ \t\n\r\f\v]+', ' ', 'g')), ''),
        btrim(regexp_replace(
            translate(lower(title), U&'\2013\2014\2010\2011\2012\2015\2212\2018\2019\02BC\0060\201C\201D\201E\00A0',
                                    '-------''''''''""" '),
            '[ \t\n\r\f\v]+', ' ', 'g')))
) STORED;

-- The readers of a title look the key up in the live books of other accounts.
CREATE INDEX ix_books_title_key ON reading.books (title_key) WHERE removed_at IS NULL;

COMMENT ON COLUMN reading.books.title_key IS
    'The soft key of the title (#1875): lowercase, one kind of dash, quote and space, no subtitle after ":". Generated. The readers on a book card match by it.';
