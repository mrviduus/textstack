-- 0046_invite_code — the personal invite link of a reader (ADR-036)
--
-- What:  ALTER TABLE identity.users ADD invite_code uuid, nullable and unique.
-- Why:   two people who know each other had no direct way to be friends: a request reached only a reader on book cards
--        or with a public book. Who holds the code can send its owner a friend request.
-- Compatibility: a new nullable column, NULL on every row: nobody has a link after the migration. The running Api does
--        not name it, so the deploy window is safe.
-- Down:  0046_invite_code.down.sql drops the column: every link stops. Friends and requests stay.

ALTER TABLE identity.users ADD COLUMN invite_code uuid;
CREATE UNIQUE INDEX ix_users_invite_code ON identity.users (invite_code) WHERE invite_code IS NOT NULL;

COMMENT ON COLUMN identity.users.invite_code IS
    'The code of the reader''s invite link: who holds it can send this reader a friend request. Null: no link, or turned off.';
