-- Undoes 0023_wishlist_in_users: since 0023 the arrays are the truth, so wishlist_items is written again from them
-- (the code before this slice reads it), then the column goes. Since 0023 an id is unique only per reader: when two
-- readers hold one id, the second gets a new id (the client finds it again by its work).
DELETE FROM public.wishlist_items;
INSERT INTO public.wishlist_items (id, user_id, ol_work_key, title, author, cover_id, created_at)
SELECT CASE WHEN row_number() OVER (PARTITION BY e->>'id' ORDER BY u.id) > 1 THEN gen_random_uuid() ELSE (e->>'id')::uuid END,
       u.id, e->>'workKey', e->>'title', e->>'author', (e->>'coverId')::integer, (e->>'createdAt')::timestamptz
FROM public.users u, jsonb_array_elements(u.wishlist) e;
COMMENT ON TABLE public.wishlist_items IS
    'Library. A book the reader wants to read, by its Open Library work key; one per reader and work.';
ALTER TABLE public.users DROP COLUMN wishlist;
