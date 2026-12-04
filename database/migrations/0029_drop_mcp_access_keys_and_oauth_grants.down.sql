-- Undoes 0029_drop_mcp_access_keys_and_oauth_grants: both tables come back as 0028 left them, filled from sessions
-- (kinds mcp_key and mcp_oauth), with 0028's view, functions and triggers. The S5 code reads neither table.

CREATE TABLE public.oauth_grants (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    client_id varchar(512) NOT NULL,
    client_name varchar(100) NOT NULL,
    redirect_uri varchar(2048) NOT NULL,
    resource varchar(512) NOT NULL,
    scope varchar(200) NOT NULL,
    access_token_hash varchar(128) NOT NULL,
    access_token_expires_at timestamptz NOT NULL,
    refresh_token_hash varchar(128) NOT NULL,
    refresh_token_expires_at timestamptz NOT NULL,
    previous_refresh_token_hash varchar(128),
    created_at timestamptz NOT NULL,
    last_used_at timestamptz,
    revoked_at timestamptz,
    CONSTRAINT pk_oauth_grants PRIMARY KEY (id),
    CONSTRAINT fk_oauth_grants_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_oauth_grants_access_token_hash ON public.oauth_grants (access_token_hash);
CREATE UNIQUE INDEX ix_oauth_grants_refresh_token_hash ON public.oauth_grants (refresh_token_hash);
CREATE INDEX ix_oauth_grants_previous_refresh_token_hash ON public.oauth_grants (previous_refresh_token_hash);
CREATE INDEX ix_oauth_grants_user_id ON public.oauth_grants (user_id);
CREATE INDEX ix_oauth_grants_refresh_token_expires_at ON public.oauth_grants (refresh_token_expires_at);
CREATE INDEX ix_oauth_grants_revoked_at ON public.oauth_grants (revoked_at) WHERE revoked_at IS NOT NULL;
COMMENT ON TABLE public.oauth_grants IS
    'Identity. An MCP OAuth token pair: one connected client of one user, until revoked.';

CREATE TABLE public.mcp_access_keys (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    name varchar(60) NOT NULL,
    key_hash varchar(128) NOT NULL,
    prefix varchar(16) NOT NULL,
    created_at timestamptz NOT NULL,
    last_used_at timestamptz,
    revoked_at timestamptz,
    CONSTRAINT pk_mcp_access_keys PRIMARY KEY (id),
    CONSTRAINT fk_mcp_access_keys_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_mcp_access_keys_key_hash ON public.mcp_access_keys (key_hash);
CREATE INDEX ix_mcp_access_keys_user_id ON public.mcp_access_keys (user_id);
COMMENT ON TABLE public.mcp_access_keys IS
    'Identity. A tsk_… MCP connect key; kept beside oauth_grants until explicitly retired (ADR-031).';

INSERT INTO public.mcp_access_keys (id, user_id, name, key_hash, prefix, created_at, last_used_at, revoked_at)
SELECT id, user_id, name, token_hash, prefix, created_at, last_used_at, revoked_at
FROM public.sessions WHERE kind = 'mcp_key';

INSERT INTO public.oauth_grants (id, user_id, client_id, client_name, redirect_uri, resource, scope,
                                 access_token_hash, access_token_expires_at, refresh_token_hash, refresh_token_expires_at,
                                 previous_refresh_token_hash, created_at, last_used_at, revoked_at)
SELECT id, user_id, client_id, client_name, redirect_uri, resource, scopes,
       access_hash, access_expires_at, token_hash, expires_at,
       previous_token_hash, created_at, last_used_at, revoked_at
FROM public.sessions WHERE kind = 'mcp_oauth';

-- 0028's mirrors and view, as 0028 made them.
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

CREATE VIEW public.user_refresh_tokens AS
    SELECT id, user_id, token_hash, expires_at, created_at, previous_token_hash, kind, family_id
    FROM public.sessions WHERE kind IN ('reader', 'admin')
    WITH CASCADED CHECK OPTION;
COMMENT ON VIEW public.user_refresh_tokens IS
    'The deploy window of 0028: the Api before S5 reads and writes sessions through this name. Dropped in S6.';
