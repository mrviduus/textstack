-- 0036_session_push_token — a reader session holds the push token of its device (#1796 slice 3a)
--
-- What:  sessions gets push_token (text, NULL by default): the Firebase Cloud Messaging (FCM) token of the Android
--        device that holds this sign-in. A refresh copies it to the new row. A sign-out or a password reset deletes
--        the row, so the token goes with it. The Api clears it when FCM answers that the token is dead.
-- Why:   a new friend request sends a push to the live sign-ins of the receiver. "Extend tables first": one sign-in
--        is one device, so the token is a column of its row, not a new table.
-- Issue: https://github.com/mrviduus/textstack/issues/1820
-- Compatibility: a new nullable column; the running Api does not name it.
-- Down:  0036_session_push_token.down.sql drops the column and its index. The devices send their tokens again after the next
--        sign-in.

ALTER TABLE identity.sessions ADD COLUMN push_token text;

-- A token is looked up on each PUT /me/v2/push-token (to take it off other rows) and on each dead-token clean-up.
CREATE INDEX ix_sessions_push_token ON identity.sessions (push_token) WHERE push_token IS NOT NULL;

COMMENT ON COLUMN identity.sessions.push_token IS
    'The FCM push token of the device of a reader session (Android). NULL: no push to this sign-in.';
