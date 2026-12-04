-- Undoes 0032_drop_oauth_and_device_tables: the three tables come back EMPTY, with the definitions of 0000 and 0002.

CREATE TABLE public.oauth_clients (
    id uuid NOT NULL,
    client_id varchar(512) NOT NULL,
    client_name varchar(100) NOT NULL,
    redirect_uris text[] NOT NULL,
    is_metadata_document boolean NOT NULL,
    created_at timestamptz NOT NULL,
    fetched_at timestamptz,
    CONSTRAINT pk_oauth_clients PRIMARY KEY (id)
);
CREATE UNIQUE INDEX ix_oauth_clients_client_id ON public.oauth_clients (client_id);
COMMENT ON TABLE public.oauth_clients IS
    'Identity. A registered MCP OAuth client (ADR-017); shared by all users.';

CREATE TABLE public.oauth_authorization_requests (
    id uuid NOT NULL,
    client_id varchar(512) NOT NULL,
    client_name varchar(100) NOT NULL,
    redirect_uri varchar(2048) NOT NULL,
    state varchar(1024),
    code_challenge varchar(128) NOT NULL,
    resource varchar(512) NOT NULL,
    scope varchar(200) NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    user_id uuid,
    code_hash varchar(128),
    denied_at timestamptz,
    consumed_at timestamptz,
    CONSTRAINT pk_oauth_authorization_requests PRIMARY KEY (id),
    CONSTRAINT fk_oauth_authorization_requests_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_oauth_authorization_requests_code_hash ON public.oauth_authorization_requests (code_hash);
CREATE INDEX ix_oauth_authorization_requests_created_at ON public.oauth_authorization_requests (created_at);
CREATE INDEX ix_oauth_authorization_requests_user_id ON public.oauth_authorization_requests (user_id);
COMMENT ON TABLE public.oauth_authorization_requests IS
    'Identity. A pending MCP OAuth authorization (PKCE), until its code is exchanged, denied or expires.';

CREATE TABLE public.device_authorizations (
    id uuid NOT NULL,
    device_code_hash varchar(128) NOT NULL,
    user_code varchar(16) NOT NULL,
    user_id uuid,
    status varchar(16) NOT NULL,
    expires_at timestamptz NOT NULL,
    interval_seconds integer NOT NULL,
    created_at timestamptz NOT NULL,
    consumed_at timestamptz,
    CONSTRAINT pk_device_authorizations PRIMARY KEY (id),
    CONSTRAINT ck_device_authorizations_status
        CHECK (status IN ('pending', 'approved', 'denied', 'expired')),
    CONSTRAINT fk_device_authorizations_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_device_authorizations_device_code_hash ON public.device_authorizations (device_code_hash);
CREATE UNIQUE INDEX ix_device_authorizations_user_code ON public.device_authorizations (user_code) WHERE status = 'pending';
CREATE INDEX ix_device_authorizations_user_id ON public.device_authorizations (user_id);
CREATE INDEX ix_device_authorizations_expires_at ON public.device_authorizations (expires_at);
COMMENT ON TABLE public.device_authorizations IS
    'Identity. A device-flow login attempt, polled by the device until approved or expired.';
