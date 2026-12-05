-- Undoes 0036_session_push_token: the push tokens go.

DROP INDEX identity.ix_sessions_push_token;
ALTER TABLE identity.sessions DROP COLUMN push_token;
