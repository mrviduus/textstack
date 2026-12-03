-- 0017_book_grants — let a friend read my book (#1763)
--
-- What:  CREATE TABLE public.book_grants: the owner of a book lets one friend read it. A grant points at two
--        books rows: the owner's book, and the grantee's own copy of the row (a books row and a book_files row
--        that name the owner's stored bytes; no copy of the file).
-- Why:   a reader shares a book with a friend; the friend's library, reading state and offline copy then
--        work as for any other book. The owner can take access back at any time.
-- Issue: https://github.com/mrviduus/textstack/issues/1763
-- Compatibility: a new table. The running Api does not name it, so the deploy window is safe.
--        Two partial indexes: a byte delete asks whether any file or cover still names a key.
-- Down:  0017_book_grants.down.sql removes the grantees' live granted books (they stop naming the owners'
--        bytes), then drops the indexes and the table with its rows.

CREATE TABLE public.book_grants (
    id uuid NOT NULL,
    owner_user_id uuid NOT NULL,
    owner_book_id uuid NOT NULL,
    grantee_user_id uuid NOT NULL,
    grantee_book_id uuid NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    CONSTRAINT pk_book_grants PRIMARY KEY (id),
    CONSTRAINT ck_book_grants_not_self CHECK (owner_user_id <> grantee_user_id),
    -- ON UPDATE CASCADE: the guest-to-account merge moves books by UPDATE ... SET user_id (ADR-031 rule 2).
    CONSTRAINT fk_book_grants_books_owner_user_id_owner_book_id FOREIGN KEY (owner_user_id, owner_book_id)
        REFERENCES public.books (user_id, id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_book_grants_books_grantee_user_id_grantee_book_id FOREIGN KEY (grantee_user_id, grantee_book_id)
        REFERENCES public.books (user_id, id) ON DELETE CASCADE ON UPDATE CASCADE
);
-- One live grant per book and friend. The limit of 5 live grants per book is in the insert's SQL.
CREATE UNIQUE INDEX ix_book_grants_owner_book_id_grantee_user_id ON public.book_grants (owner_book_id, grantee_user_id)
    WHERE revoked_at IS NULL;
CREATE INDEX ix_book_grants_owner_user_id ON public.book_grants (owner_user_id);
CREATE INDEX ix_book_grants_grantee_user_id_grantee_book_id ON public.book_grants (grantee_user_id, grantee_book_id);
COMMENT ON TABLE public.book_grants IS
    'Friends. The owner of a book lets a friend read it: the grantee gets a books row that names the owner''s bytes. Revoke sets revoked_at.';

-- A released key is deleted only when no file or cover names it any more (a granted book names its owner's).
CREATE INDEX ix_book_files_server_storage_key ON public.book_files (server_storage_key) WHERE server_storage_key IS NOT NULL;
CREATE INDEX ix_books_cover_key ON public.books (cover_key) WHERE cover_key IS NOT NULL;
