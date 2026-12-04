-- 0023_wishlist_in_users — the "Want to read" list moves from wishlist_items to users.wishlist (#1783 S1)
--
-- What:  ALTER TABLE public.users ADD wishlist jsonb NOT NULL DEFAULT '[]', an array, with a CHECK. Then copy the
--        rows of wishlist_items into it, the oldest first. An element is
--        {id, workKey, title, author, coverId, createdAt} (author and coverId may be null).
-- Why:   a small 1:N list that is always read whole goes into its parent as jsonb (#1783).
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: a new column with a default. The running Api still writes wishlist_items in the deploy window.
--        Before S2 drops the table, it copies the rows that the old Api added after 0023 ran (created_at later
--        than 0023, a work that the array does not have). A remove in the window is not copied: that book stays
--        on the list, and the reader removes it again. Accepted: the window is short. The Api counts this file for readiness,
--        so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0023_wishlist_in_users.down.sql writes the arrays back into wishlist_items, then drops the column.

ALTER TABLE public.users
    ADD COLUMN wishlist jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT ck_users_wishlist CHECK (jsonb_typeof(wishlist) = 'array');

UPDATE public.users u SET wishlist = w.items
FROM (
    SELECT user_id, jsonb_agg(jsonb_build_object(
               'id', id, 'workKey', ol_work_key, 'title', title, 'author', author, 'coverId', cover_id,
               'createdAt', created_at) ORDER BY created_at, id) AS items
    FROM public.wishlist_items GROUP BY user_id
) w
WHERE w.user_id = u.id;

COMMENT ON TABLE public.wishlist_items IS
    'Library. Not used: the "Want to read" list is users.wishlist since 0023. Drops in S2.';
