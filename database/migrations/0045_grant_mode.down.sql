-- 0045_grant_mode down: every grant is "book only" again; which ones were "together" goes with the column.
ALTER TABLE reading.books DROP COLUMN grant_mode;
