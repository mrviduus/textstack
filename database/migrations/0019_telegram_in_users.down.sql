-- 0019_telegram_in_users down: the links on users go back into telegram_links (the code before this slice reads
-- it), then the columns go. An upsert: a link made after 0019 replaces the row of its user, and a row that users
-- has no link for stays as it is.
INSERT INTO public.telegram_links (user_id, code_hash, code_expires_at, chat_id, linked_at)
SELECT id, telegram_code_hash, telegram_code_expires_at, telegram_chat_id, telegram_linked_at
FROM public.users
WHERE telegram_code_hash IS NOT NULL OR telegram_chat_id IS NOT NULL
ON CONFLICT (user_id) DO UPDATE SET
    code_hash = EXCLUDED.code_hash,
    code_expires_at = EXCLUDED.code_expires_at,
    chat_id = EXCLUDED.chat_id,
    linked_at = EXCLUDED.linked_at;
COMMENT ON TABLE public.telegram_links IS
    'Identity. The Telegram chat of an account: a one-time link code until Start, then the chat id.';
ALTER TABLE public.users
    DROP COLUMN telegram_chat_id,
    DROP COLUMN telegram_linked_at,
    DROP COLUMN telegram_code_hash,
    DROP COLUMN telegram_code_expires_at;
