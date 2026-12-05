-- Undoes 0036_session_push_token: the push tokens go.

ALTER TABLE identity.sessions DROP COLUMN push_token;
