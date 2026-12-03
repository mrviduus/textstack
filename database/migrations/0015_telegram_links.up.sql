-- 0015_telegram_links — the Telegram chat of a reader's account (#1754)
--
-- What:  CREATE TABLE public.telegram_links: one row per user. A one-time link code (hashed, 10 minutes)
--        until the reader presses Start in the bot; then the chat id.
-- Why:   friend requests reach the reader in Telegram (catalog and friends, W2-W4).
-- Issue: https://github.com/mrviduus/textstack/issues/1754
-- Compatibility: a new table. The running Api does not name it, so the deploy window is safe.
-- Down:  0015_telegram_links.down.sql drops the table with its rows.

CREATE TABLE public.telegram_links (
    user_id uuid NOT NULL,
    code_hash varchar(64),
    code_expires_at timestamptz,
    chat_id bigint,
    linked_at timestamptz,
    CONSTRAINT pk_telegram_links PRIMARY KEY (user_id),
    CONSTRAINT ck_telegram_links_code CHECK ((code_hash IS NULL) = (code_expires_at IS NULL)),
    CONSTRAINT ck_telegram_links_chat CHECK ((chat_id IS NULL) = (linked_at IS NULL)),
    CONSTRAINT fk_telegram_links_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_telegram_links_code_hash ON public.telegram_links (code_hash) WHERE code_hash IS NOT NULL;
COMMENT ON TABLE public.telegram_links IS
    'Identity. The Telegram chat of an account: a one-time link code until Start, then the chat id.';
