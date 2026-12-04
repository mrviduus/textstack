-- 0024_drop_wishlist_items — the "Want to read" table goes; the list is users.wishlist since 0023 (#1783 S2)
--
-- What:  1. A final sync: a row that the old Api added in the deploy window of 0023 (created_at later than 0023
--           ran), for a work that the reader's array does not have, is appended to users.wishlist.
--        2. DROP TABLE public.wishlist_items.
-- Why:   a small list that is always read whole lives in its parent (#1783). No code names the table since PR #1785.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api does not name the table, so the deploy window is safe. Older rows are not copied:
--        a remove under the new code leaves the old row, and it must not come back. A remove in the window of 0023
--        is lost (accepted in 0023). The Api counts this file for readiness, so /me/v2 answers 503 until it is
--        applied; compose runs the migrator first.
-- Down:  0024_drop_wishlist_items.down.sql recreates the table as 0023 left it and fills it from users.wishlist.

WITH added AS (
    SELECT w.user_id, jsonb_agg(jsonb_build_object(
               'id', CASE WHEN EXISTS (SELECT FROM jsonb_array_elements(u.wishlist) x WHERE x->>'id' = w.id::text)
                          THEN gen_random_uuid() ELSE w.id END,
               'workKey', w.ol_work_key, 'title', w.title, 'author', w.author, 'coverId', w.cover_id,
               'createdAt', w.created_at) ORDER BY w.created_at, w.id) AS items
    FROM public.wishlist_items w
    JOIN public.users u ON u.id = w.user_id
    WHERE w.created_at > (SELECT applied_at FROM public.schema_migrations WHERE version = 23)
      AND NOT EXISTS (SELECT FROM jsonb_array_elements(u.wishlist) x WHERE x->>'workKey' = w.ol_work_key)
    GROUP BY w.user_id
)
UPDATE public.users u SET wishlist = u.wishlist || a.items
FROM added a
WHERE a.user_id = u.id;

DROP TABLE public.wishlist_items;
