-- 0048_blocks — a reader blocks another reader
--
-- What:  CREATE TABLE social.blocks: one row for each reader that an account blocked.
-- Why:   a blocked reader and the one who blocked do not see each other on book cards and in the search, and no friend
--        request goes between them (ADR-036 section 8).
-- Compatibility: a new, empty table. The running Api does not name it, so the deploy window is safe.
-- Down:  0048_blocks.down.sql drops the table: the blocks are lost.

CREATE TABLE social.blocks (
    blocker_user_id uuid NOT NULL,
    blocked_user_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_blocks PRIMARY KEY (blocker_user_id, blocked_user_id),
    CONSTRAINT ck_blocks_not_self CHECK (blocker_user_id <> blocked_user_id),
    CONSTRAINT fk_blocks_users_blocker_user_id FOREIGN KEY (blocker_user_id)
        REFERENCES identity.users (id) ON DELETE CASCADE,
    CONSTRAINT fk_blocks_users_blocked_user_id FOREIGN KEY (blocked_user_id)
        REFERENCES identity.users (id) ON DELETE CASCADE
);
CREATE INDEX ix_blocks_blocked_user_id ON social.blocks (blocked_user_id);
COMMENT ON TABLE social.blocks IS
    'Friends. One reader blocked another: neither finds the other or sends a friend request, until the blocker ends it.';
