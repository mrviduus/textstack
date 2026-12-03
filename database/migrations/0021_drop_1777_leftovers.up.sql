-- 0021_drop_1777_leftovers — drop the tables the #1777 code slices stopped using (26 → 22 app tables)
--
-- What:  1. DROP TABLE admin_settings (the admin session lifetimes are configuration, PR #1780).
--        2. A final sync of telegram_links into users.telegram_*, then DROP TABLE telegram_links (0019 moved it).
--        3. DROP TABLE book_grants and friendships (0020: a grant is the friend's books row, a friendship is the
--           accepted friend request).
-- Why:   a fact is stored once (#1777). The code of PRs #1779-#1782 is deployed and names none of these.
--        (0019's header says "0020 copies the rows again"; the real number is this file, 0021.)
--        book_insight.review_json drops in the next migration: the Api before this PR still writes it.
-- Issue: https://github.com/mrviduus/textstack/issues/1777
-- Compatibility: the running Api names none of these, so the deploy window is safe. The Api counts this file for
--        readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0021_drop_1777_leftovers.down.sql recreates the four tables. friendships, book_grants and
--        telegram_links come back filled from friend_requests, books and users. admin_settings comes back EMPTY:
--        its rows come back only from a backup taken before this ran.

-- 1. The runtime settings of the old admin panel.
DROP TABLE public.admin_settings;

-- 2. The deploy window of 0019: the old Api still wrote telegram_links. The final sync copies what it changed.
-- 2a. A chat that 0019 copied (linked before 0019 ran) and that the old Api then unlinked: unlink it on users too.
UPDATE public.users u SET telegram_chat_id = NULL, telegram_linked_at = NULL
WHERE u.telegram_chat_id IS NOT NULL
  AND u.telegram_linked_at <= (SELECT applied_at FROM public.schema_migrations WHERE version = 19)
  AND NOT EXISTS (SELECT FROM public.telegram_links t WHERE t.user_id = u.id AND t.chat_id = u.telegram_chat_id);

-- 2b. A chat that the old Api linked after 0019 ran, newer than the user's columns. A chat that another account
-- holds is skipped (ix_users_telegram_chat_id): that account keeps it. A chat on two rows goes to the newest link
-- only (as in 0019). Link codes are not copied: they expire in 10 minutes. Accepted: a chat that the old Api linked
-- in the window and the user then unlinked under the new code comes back. On 2026-12-03 production's table and
-- columns were the same (one chat), so the sync changes nothing there.
UPDATE public.users u SET telegram_chat_id = t.chat_id, telegram_linked_at = t.linked_at,
    telegram_code_hash = NULL, telegram_code_expires_at = NULL
FROM (
    SELECT DISTINCT ON (chat_id) user_id, chat_id, linked_at FROM public.telegram_links
    WHERE chat_id IS NOT NULL
    ORDER BY chat_id, linked_at DESC, user_id
) t
WHERE t.user_id = u.id
  AND t.linked_at > (SELECT applied_at FROM public.schema_migrations WHERE version = 19)
  AND (u.telegram_linked_at IS NULL OR t.linked_at > u.telegram_linked_at)
  AND NOT EXISTS (SELECT FROM public.users o WHERE o.telegram_chat_id = t.chat_id AND o.id <> u.id);

DROP TABLE public.telegram_links;

-- 3. Friends and grants: the new code reads friend_requests and books only.
DROP TABLE public.book_grants;
DROP TABLE public.friendships;
