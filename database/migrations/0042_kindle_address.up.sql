-- 0042_kindle_address — the Kindle address of an account, for "Send to Kindle" (#2018)
--
-- What:  ALTER TABLE identity.users ADD kindle_email text, nullable.
-- Why:   the reader saves the address once; each send to Kindle reads it. The column is 1:1 with users,
--        so it goes into users and not into a new table.
-- Issue: https://github.com/mrviduus/textstack/issues/2018
-- Compatibility: a new nullable column. The running Api does not name it, so the deploy window is safe.
-- Down:  0042_kindle_address.down.sql drops the column and the saved addresses.

ALTER TABLE identity.users ADD COLUMN kindle_email text;

COMMENT ON COLUMN identity.users.kindle_email IS
    'The Kindle address of the account (…@kindle.com), trimmed and lower-case; "Send to Kindle" mails the book file to it. Null: none saved.';
