-- 0019_telegram_in_users — the Telegram chat and link code move from telegram_links to users (#1777)
--
-- What:  ALTER TABLE public.users ADD telegram_chat_id, telegram_linked_at, telegram_code_hash and
--        telegram_code_expires_at, all nullable, with the CHECKs of 0015 and two partial unique indexes.
--        Then copy the rows of telegram_links into them.
-- Why:   telegram_links is 1:1 with users. A 1:1 table goes into its parent as columns (#1777, slice S3).
-- Issue: https://github.com/mrviduus/textstack/issues/1777
-- Compatibility: new nullable columns. The running Api still writes telegram_links in the deploy window;
--        0020 copies the rows again before it drops the table (S3b). The Api counts this file for
--        readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0019_telegram_in_users.down.sql upserts the columns back into telegram_links, then drops them.

ALTER TABLE public.users
    ADD COLUMN telegram_chat_id bigint,
    ADD COLUMN telegram_linked_at timestamptz,
    ADD COLUMN telegram_code_hash varchar(64),
    ADD COLUMN telegram_code_expires_at timestamptz,
    ADD CONSTRAINT ck_users_telegram_code CHECK ((telegram_code_hash IS NULL) = (telegram_code_expires_at IS NULL)),
    ADD CONSTRAINT ck_users_telegram_chat CHECK ((telegram_chat_id IS NULL) = (telegram_linked_at IS NULL));
CREATE UNIQUE INDEX ix_users_telegram_chat_id ON public.users (telegram_chat_id) WHERE telegram_chat_id IS NOT NULL;
CREATE UNIQUE INDEX ix_users_telegram_code_hash ON public.users (telegram_code_hash) WHERE telegram_code_hash IS NOT NULL;

-- telegram_links has no unique chat_id, so a chat can be on two rows. Only the newest link of a chat is copied
-- (DISTINCT ON); an older one keeps its code but loses the chat. So the unique index never fails the copy.
UPDATE public.users u SET
    telegram_chat_id = CASE WHEN w.user_id IS NOT NULL THEN t.chat_id END,
    telegram_linked_at = CASE WHEN w.user_id IS NOT NULL THEN t.linked_at END,
    telegram_code_hash = t.code_hash,
    telegram_code_expires_at = t.code_expires_at
FROM public.telegram_links t
LEFT JOIN (
    SELECT DISTINCT ON (chat_id) user_id FROM public.telegram_links
    WHERE chat_id IS NOT NULL
    ORDER BY chat_id, linked_at DESC, user_id
) w ON w.user_id = t.user_id
WHERE t.user_id = u.id;

COMMENT ON TABLE public.telegram_links IS
    'Identity. Not used: the Telegram chat and link code are users.telegram_* since 0019. Drops in 0020.';
