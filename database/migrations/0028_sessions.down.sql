-- 0028_sessions down — the keys and the grants go back to their tables, sessions back to user_refresh_tokens.
-- An upsert by id: a row the old Api wrote after 0028 stays, and the sessions copy (newer) wins for one both have.
-- The mirrors go first, so the upsert does not copy itself back.

DROP TRIGGER mirror_to_sessions ON public.oauth_grants;
DROP TRIGGER mirror_to_sessions ON public.mcp_access_keys;
DROP FUNCTION public.mirror_oauth_grant();
DROP FUNCTION public.mirror_mcp_access_key();

-- A key or grant with no sessions copy is dead: the grant sweep deleted it after a revoke or an expiry. Its old row
-- must not come back live.
UPDATE public.mcp_access_keys SET revoked_at = now()
WHERE revoked_at IS NULL AND id NOT IN (SELECT id FROM public.sessions);
UPDATE public.oauth_grants SET revoked_at = now()
WHERE revoked_at IS NULL AND id NOT IN (SELECT id FROM public.sessions);

INSERT INTO public.mcp_access_keys (id, user_id, name, key_hash, prefix, created_at, last_used_at, revoked_at)
SELECT id, user_id, name, token_hash, prefix, created_at, last_used_at, revoked_at
FROM public.sessions WHERE kind = 'mcp_key'
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name, key_hash = EXCLUDED.key_hash, prefix = EXCLUDED.prefix,
    last_used_at = EXCLUDED.last_used_at, revoked_at = EXCLUDED.revoked_at;

INSERT INTO public.oauth_grants (id, user_id, client_id, client_name, redirect_uri, resource, scope,
                                 access_token_hash, access_token_expires_at, refresh_token_hash, refresh_token_expires_at,
                                 previous_refresh_token_hash, created_at, last_used_at, revoked_at)
SELECT id, user_id, client_id, client_name, redirect_uri, resource, scopes,
       access_hash, access_expires_at, token_hash, expires_at,
       previous_token_hash, created_at, last_used_at, revoked_at
FROM public.sessions WHERE kind = 'mcp_oauth'
ON CONFLICT (id) DO UPDATE SET
    client_id = EXCLUDED.client_id, client_name = EXCLUDED.client_name, redirect_uri = EXCLUDED.redirect_uri,
    resource = EXCLUDED.resource, scope = EXCLUDED.scope,
    access_token_hash = EXCLUDED.access_token_hash, access_token_expires_at = EXCLUDED.access_token_expires_at,
    refresh_token_hash = EXCLUDED.refresh_token_hash, refresh_token_expires_at = EXCLUDED.refresh_token_expires_at,
    previous_refresh_token_hash = EXCLUDED.previous_refresh_token_hash,
    last_used_at = EXCLUDED.last_used_at, revoked_at = EXCLUDED.revoked_at;

DELETE FROM public.sessions WHERE kind IN ('mcp_key', 'mcp_oauth');

DROP VIEW public.user_refresh_tokens;

DROP INDEX public.ix_sessions_revoked_at;
DROP INDEX public.ix_sessions_access_hash;
ALTER TABLE public.sessions
    DROP CONSTRAINT ck_sessions_mcp_oauth,
    DROP CONSTRAINT ck_sessions_mcp_key,
    DROP COLUMN name,
    DROP COLUMN prefix,
    DROP COLUMN client_id,
    DROP COLUMN client_name,
    DROP COLUMN redirect_uri,
    DROP COLUMN resource,
    DROP COLUMN scopes,
    DROP COLUMN access_hash,
    DROP COLUMN access_expires_at,
    DROP COLUMN last_used_at,
    DROP COLUMN revoked_at,
    DROP CONSTRAINT ck_sessions_kind,
    ADD CONSTRAINT ck_sessions_kind CHECK (kind IN ('reader', 'admin'));

ALTER TABLE public.sessions RENAME CONSTRAINT ck_sessions_kind TO ck_user_refresh_tokens_kind;
ALTER TABLE public.sessions RENAME CONSTRAINT pk_sessions TO pk_user_refresh_tokens;
ALTER TABLE public.sessions RENAME CONSTRAINT fk_sessions_users_user_id TO fk_user_refresh_tokens_users_user_id;
ALTER INDEX public.ix_sessions_token_hash RENAME TO ix_user_refresh_tokens_token_hash;
ALTER INDEX public.ix_sessions_previous_token_hash RENAME TO ix_user_refresh_tokens_previous_token_hash;
ALTER INDEX public.ix_sessions_user_id RENAME TO ix_user_refresh_tokens_user_id;
ALTER INDEX public.ix_sessions_expires_at RENAME TO ix_user_refresh_tokens_expires_at;
ALTER INDEX public.ix_sessions_family_id_expires_at RENAME TO ix_user_refresh_tokens_family_id_expires_at;
ALTER TABLE public.sessions RENAME TO user_refresh_tokens;
COMMENT ON TABLE public.user_refresh_tokens IS
    'Identity. A session (refresh token) of a reader or an admin; deleted when it expires or is revoked.';
