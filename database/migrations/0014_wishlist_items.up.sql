-- 0014_wishlist_items — the books a reader wants to read, found in Open Library (#1752)
--
-- What:  CREATE TABLE public.wishlist_items: one row per (reader, Open Library work).
-- Why:   the "Want to read" tab of the library. The book is not in the library yet: the row keeps only
--        what the card shows (work key, title, author, cover id).
-- Issue: https://github.com/mrviduus/textstack/issues/1752
-- Compatibility: a new table. The running Api does not name it, so the deploy window is safe.
-- Down:  0014_wishlist_items.down.sql drops the table with its rows.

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
    'Library. A book the reader wants to read, by its Open Library work key; one per reader and work.';
