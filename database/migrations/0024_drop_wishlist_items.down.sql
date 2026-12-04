-- Undoes 0024_drop_wishlist_items: the table comes back as 0014 made it, with the comment of 0023, filled from
-- users.wishlist (the arrays are the truth). An id that two readers hold: the second gets a new id (as 0023's down).
CREATE TABLE public.wishlist_items (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    ol_work_key varchar(32) NOT NULL,
    title varchar(500) NOT NULL,
    author varchar(500),
    cover_id integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_wishlist_items PRIMARY KEY (id),
    CONSTRAINT ck_wishlist_items_ol_work_key CHECK (ol_work_key ~ '^OL[0-9]+W$'),
    CONSTRAINT fk_wishlist_items_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_wishlist_items_user_id_ol_work_key ON public.wishlist_items (user_id, ol_work_key);
COMMENT ON TABLE public.wishlist_items IS
    'Library. Not used: the "Want to read" list is users.wishlist since 0023. Drops in S2.';

INSERT INTO public.wishlist_items (id, user_id, ol_work_key, title, author, cover_id, created_at)
SELECT CASE WHEN row_number() OVER (PARTITION BY e->>'id' ORDER BY u.id) > 1 THEN gen_random_uuid() ELSE (e->>'id')::uuid END,
       u.id, e->>'workKey', e->>'title', e->>'author', (e->>'coverId')::integer, (e->>'createdAt')::timestamptz
FROM public.users u, jsonb_array_elements(u.wishlist) e;
