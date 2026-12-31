-- 0047_messages_read_through — how far an account read the messages of TextStack (story 19)
--
-- What:  ALTER TABLE identity.users ADD messages_read_through integer, nullable; then DEFAULT 0 for new accounts.
-- Why:   a new account gets a welcome message with a badge. The number is the id of the last message the reader opened,
--        so a message read on the phone is read on the computer too. The texts are in the app, not in the database.
-- Compatibility: NULL on every account of today: no welcome for them. A guest of today gets 0, because the welcome shows
--        when the guest makes an account. The running Api does not name the column, so the deploy window is safe.
-- Down:  0047_messages_read_through.down.sql drops the column.

ALTER TABLE identity.users ADD COLUMN messages_read_through integer;
ALTER TABLE identity.users ALTER COLUMN messages_read_through SET DEFAULT 0;
UPDATE identity.users SET messages_read_through = 0 WHERE is_guest;

COMMENT ON COLUMN identity.users.messages_read_through IS
    'The id of the last TextStack message the reader opened; 0: none. Null: an account from before the messages, which gets no welcome.';
