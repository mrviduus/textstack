-- 0031_device_login_sessions — a device-flow login is a sessions row (ADR-038 decision C, #1783 S7b)
--
-- What:  sessions gets a status (pending | approved | active | denied, default active), a device_code_hash (unique)
--        and a user_code (unique while pending). A device login is a reader row:
--          pending  → the device polls; no user yet,
--          approved → a signed-in reader approved the user code; the next poll redeems it,
--          active   → redeemed: the row is the reader session the poll got (token_hash, expires_at, created_at set),
--          denied   → the reader denied it; no user.
--        user_id is NULL only while pending or denied; token_hash is NULL only while not active; a row that is not
--        active is a reader row (ck_sessions_device_login). Nothing reads a row by a NULL token_hash, so the queries of the sessions
--        stay as they are. A password reset deletes an approved row with the other reader rows, and the session
--        sweep deletes a row after its deadline (expires_at).
-- Why:   the device flow needs no table of its own (ADR-038 decision C). device_authorizations drops in S8.
-- Issue: https://github.com/mrviduus/textstack/issues/1809
-- Compatibility: the running Api (S7a) still writes device_authorizations, and every row it writes to sessions gets
--        status active. A device login started on it and polled on the new Api answers expired_token; the device
--        asks for a new code (a login lives 10 minutes). The Api counts this file for readiness, so /me/v2 answers
--        503 until it is applied; compose runs the migrator first.
-- Down:  0031_device_login_sessions.down.sql deletes the rows that are not active (a device login in flight; the
--        device asks again) and drops the columns, the CHECKs and the indexes.

ALTER TABLE public.sessions
    ADD COLUMN status varchar(16) NOT NULL DEFAULT 'active',
    ADD COLUMN device_code_hash varchar(128),
    ADD COLUMN user_code varchar(16),
    ALTER COLUMN user_id DROP NOT NULL,
    ALTER COLUMN token_hash DROP NOT NULL,
    ADD CONSTRAINT ck_sessions_status CHECK (status IN ('pending', 'approved', 'active', 'denied')),
    ADD CONSTRAINT ck_sessions_device_login CHECK (CASE WHEN status = 'active'
        THEN user_id IS NOT NULL AND token_hash IS NOT NULL
        ELSE kind = 'reader' AND device_code_hash IS NOT NULL AND user_code IS NOT NULL AND token_hash IS NULL
             AND (user_id IS NOT NULL) = (status = 'approved') END);
CREATE UNIQUE INDEX ix_sessions_device_code_hash ON public.sessions (device_code_hash) WHERE device_code_hash IS NOT NULL;
-- Two logins created at once with one random code: the second insert fails (23505) and the caller mints another
-- code. A pending login past its deadline holds its code until the sweep deletes it.
CREATE UNIQUE INDEX ix_sessions_user_code ON public.sessions (user_code) WHERE status = 'pending';
