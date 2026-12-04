-- Undoes 0031_device_login_sessions: the device logins in flight go (the device asks for a new code; the old Api
-- reads device_authorizations, which is still there), and the columns, the CHECKs and the indexes go.

DELETE FROM public.sessions WHERE status <> 'active';
DROP INDEX public.ix_sessions_user_code;
DROP INDEX public.ix_sessions_device_code_hash;
ALTER TABLE public.sessions
    DROP CONSTRAINT ck_sessions_device_login,
    DROP CONSTRAINT ck_sessions_status,
    ALTER COLUMN token_hash SET NOT NULL,
    ALTER COLUMN user_id SET NOT NULL,
    DROP COLUMN user_code,
    DROP COLUMN device_code_hash,
    DROP COLUMN status;
