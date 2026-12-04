-- Undoes 0030_stateless_oauth: password_reset_tokens comes back EMPTY, as 0029 left it; origin_code_hash goes;
-- client_id is varchar(512) again (a longer signed client id is cut, so that grant refreshes no more).

DROP INDEX public.ix_sessions_origin_code_hash;
ALTER TABLE public.sessions
    DROP COLUMN origin_code_hash,
    ALTER COLUMN client_id TYPE varchar(512) USING left(client_id, 512);

CREATE TABLE public.password_reset_tokens (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    token_hash varchar(128) NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL,
    used boolean NOT NULL,
    CONSTRAINT pk_password_reset_tokens PRIMARY KEY (id),
    CONSTRAINT fk_password_reset_tokens_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_password_reset_tokens_token_hash ON public.password_reset_tokens (token_hash);
CREATE INDEX ix_password_reset_tokens_user_id ON public.password_reset_tokens (user_id);
CREATE INDEX ix_password_reset_tokens_expires_at ON public.password_reset_tokens (expires_at);
COMMENT ON TABLE public.password_reset_tokens IS
    'Identity. A password reset code; single use, short-lived.';
