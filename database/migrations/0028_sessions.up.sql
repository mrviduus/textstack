-- 0028_sessions — one sessions table holds reader and admin sessions, MCP connect keys and MCP OAuth grants
-- (ADR-038 decision A, #1783 S5)
--
-- What:  1. ALTER TABLE user_refresh_tokens RENAME TO sessions, with its constraints and indexes.
--        2. kind is reader | admin | mcp_key | mcp_oauth. New columns: name, prefix (a key), client_id, client_name,
--           redirect_uri, resource, scopes, access_hash, access_expires_at (a grant), last_used_at, revoked_at.
--           A CHECK per kind keeps the columns that kind needs NOT NULL.
--        3. Copy every row of mcp_access_keys and oauth_grants, revoked rows too (the key list shows them), with
--           the same id and hashes, so nobody reconnects:
--           a key   → token_hash = key_hash, expires_at = 'infinity' (a key does not expire), family_id = id;
--           a grant → token_hash = refresh_token_hash, previous_token_hash = previous_refresh_token_hash,
--                     expires_at = refresh_token_expires_at, access_hash = access_token_hash, family_id = id.
--        4. A view public.user_refresh_tokens over the reader and admin rows, for the deploy window (below).
--        5. Triggers on mcp_access_keys and oauth_grants copy each later write of the old Api into sessions.
-- Why:   a credential is stored in one table, and a password reset revokes all of them in one place (ADR-038).
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api names user_refresh_tokens in every sign-in, refresh, sign-out, reset and sweep.
--        The view is a simple view, so Postgres updates it: INSERT, UPDATE, DELETE and RETURNING through it act on
--        sessions, and WITH CASCADED CHECK OPTION keeps those writes to reader and admin rows. The running Api
--        still reads and writes mcp_access_keys and oauth_grants. They stay until S6, and the triggers of step 5
--        copy each insert and update (a new key or grant, a rotation, a touch, a revoke, a reset's revoke) into
--        sessions in the same transaction, so S6 needs no final sync. The new code names only sessions. The view,
--        the triggers and the two tables drop in S6. The Api counts this file for readiness, so /me/v2 answers 503
--        until it is applied; compose runs the migrator first.
--        Rollback: schema first. The new Api writes keys and grants only to sessions, so the old Api with the
--        schema still at 0028 would read stale keys and grants (a revoke it does not see).
-- Down:  0028_sessions.down.sql revokes an old key or grant that has no sessions copy (the sweep deleted it), copies
--        the rest back into their tables (an upsert by id), deletes them from sessions, drops the mirrors, the view and
--        the new columns and renames the table back. Nothing is lost.

-- 1. The rename. RENAME CONSTRAINT renames the primary key's index with it.
ALTER TABLE public.user_refresh_tokens RENAME TO sessions;
ALTER TABLE public.sessions RENAME CONSTRAINT pk_user_refresh_tokens TO pk_sessions;
ALTER TABLE public.sessions RENAME CONSTRAINT fk_user_refresh_tokens_users_user_id TO fk_sessions_users_user_id;
ALTER INDEX public.ix_user_refresh_tokens_token_hash RENAME TO ix_sessions_token_hash;
ALTER INDEX public.ix_user_refresh_tokens_previous_token_hash RENAME TO ix_sessions_previous_token_hash;
ALTER INDEX public.ix_user_refresh_tokens_user_id RENAME TO ix_sessions_user_id;
ALTER INDEX public.ix_user_refresh_tokens_expires_at RENAME TO ix_sessions_expires_at;
ALTER INDEX public.ix_user_refresh_tokens_family_id_expires_at RENAME TO ix_sessions_family_id_expires_at;

-- 2. The kinds and their columns. The lengths are the old tables' ones.
ALTER TABLE public.sessions
    DROP CONSTRAINT ck_user_refresh_tokens_kind,
    ADD CONSTRAINT ck_sessions_kind CHECK (kind IN ('reader', 'admin', 'mcp_key', 'mcp_oauth')),
    ADD COLUMN name varchar(60),
    ADD COLUMN prefix varchar(16),
    ADD COLUMN client_id varchar(512),
    ADD COLUMN client_name varchar(100),
    ADD COLUMN redirect_uri varchar(2048),
    ADD COLUMN resource varchar(512),
    ADD COLUMN scopes varchar(200),
    ADD COLUMN access_hash varchar(128),
    ADD COLUMN access_expires_at timestamptz,
    ADD COLUMN last_used_at timestamptz,
    ADD COLUMN revoked_at timestamptz,
    ADD CONSTRAINT ck_sessions_mcp_key CHECK (kind <> 'mcp_key' OR (name IS NOT NULL AND prefix IS NOT NULL)),
    ADD CONSTRAINT ck_sessions_mcp_oauth CHECK (kind <> 'mcp_oauth' OR (
        client_id IS NOT NULL AND client_name IS NOT NULL AND redirect_uri IS NOT NULL AND resource IS NOT NULL
        AND scopes IS NOT NULL AND access_hash IS NOT NULL AND access_expires_at IS NOT NULL));
-- A grant's access token is looked up by its hash on every MCP call.
CREATE UNIQUE INDEX ix_sessions_access_hash ON public.sessions (access_hash) WHERE access_hash IS NOT NULL;
-- The grant sweep reads revoked rows.
CREATE INDEX ix_sessions_revoked_at ON public.sessions (revoked_at) WHERE revoked_at IS NOT NULL;
COMMENT ON TABLE public.sessions IS
    'Identity. A credential of a user: a reader or admin session (refresh token), an MCP connect key or an MCP OAuth grant (ADR-038).';

-- 3. The keys and the grants.
INSERT INTO public.sessions (id, user_id, kind, token_hash, family_id, expires_at, created_at, name, prefix, last_used_at, revoked_at)
SELECT id, user_id, 'mcp_key', key_hash, id, 'infinity', created_at, name, prefix, last_used_at, revoked_at
FROM public.mcp_access_keys;

INSERT INTO public.sessions (id, user_id, kind, token_hash, previous_token_hash, family_id, expires_at, created_at,
                             client_id, client_name, redirect_uri, resource, scopes, access_hash, access_expires_at,
                             last_used_at, revoked_at)
SELECT id, user_id, 'mcp_oauth', refresh_token_hash, previous_refresh_token_hash, id, refresh_token_expires_at, created_at,
       client_id, client_name, redirect_uri, resource, scope, access_token_hash, access_token_expires_at,
       last_used_at, revoked_at
FROM public.oauth_grants;

-- 4. The deploy window's view (dropped in S6).
CREATE VIEW public.user_refresh_tokens AS
    SELECT id, user_id, token_hash, expires_at, created_at, previous_token_hash, kind, family_id
    FROM public.sessions WHERE kind IN ('reader', 'admin')
    WITH CASCADED CHECK OPTION;
COMMENT ON VIEW public.user_refresh_tokens IS
    'The deploy window of 0028: the Api before S5 reads and writes sessions through this name. Dropped in S6.';

-- 5. The deploy window's mirrors (dropped in S6 with the two tables). A key or grant that the old Api creates,
--    rotates, touches or revokes after this file ran reaches its sessions copy at once: a revoke in the window
--    is a revoke for the new Api too. A revoke keeps the first time; a delete (the old grant sweep) is not copied,
--    the new sweep deletes the copy.
CREATE FUNCTION public.mirror_mcp_access_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO public.sessions AS s (id, user_id, kind, token_hash, family_id, expires_at, created_at, name, prefix, last_used_at, revoked_at)
    VALUES (NEW.id, NEW.user_id, 'mcp_key', NEW.key_hash, NEW.id, 'infinity', NEW.created_at, NEW.name, NEW.prefix, NEW.last_used_at, NEW.revoked_at)
    ON CONFLICT (id) DO UPDATE SET
        last_used_at = GREATEST(s.last_used_at, EXCLUDED.last_used_at),
        revoked_at = COALESCE(s.revoked_at, EXCLUDED.revoked_at);
    RETURN NULL;
END $$;
CREATE TRIGGER mirror_to_sessions AFTER INSERT OR UPDATE ON public.mcp_access_keys
    FOR EACH ROW EXECUTE FUNCTION public.mirror_mcp_access_key();

CREATE FUNCTION public.mirror_oauth_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO public.sessions AS s (id, user_id, kind, token_hash, previous_token_hash, family_id, expires_at, created_at,
                                      client_id, client_name, redirect_uri, resource, scopes, access_hash, access_expires_at,
                                      last_used_at, revoked_at)
    VALUES (NEW.id, NEW.user_id, 'mcp_oauth', NEW.refresh_token_hash, NEW.previous_refresh_token_hash, NEW.id,
            NEW.refresh_token_expires_at, NEW.created_at, NEW.client_id, NEW.client_name, NEW.redirect_uri, NEW.resource,
            NEW.scope, NEW.access_token_hash, NEW.access_token_expires_at, NEW.last_used_at, NEW.revoked_at)
    ON CONFLICT (id) DO UPDATE SET
        -- A rotation by the old Api: its tokens are the ones the client now holds.
        token_hash = EXCLUDED.token_hash, previous_token_hash = EXCLUDED.previous_token_hash,
        expires_at = EXCLUDED.expires_at, access_hash = EXCLUDED.access_hash, access_expires_at = EXCLUDED.access_expires_at,
        last_used_at = GREATEST(s.last_used_at, EXCLUDED.last_used_at),
        revoked_at = COALESCE(s.revoked_at, EXCLUDED.revoked_at);
    RETURN NULL;
END $$;
CREATE TRIGGER mirror_to_sessions AFTER INSERT OR UPDATE ON public.oauth_grants
    FOR EACH ROW EXECUTE FUNCTION public.mirror_oauth_grant();
