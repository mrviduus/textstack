-- 0017_book_grants down: the live grants end first, as a revoke does: each grantee's book is removed and stops
-- naming the owner's bytes and cover (the code before 0017 would let the grantee delete them). Then the indexes
-- and the table go, with their rows. The removed granted books stay as removed plain books.
WITH live AS (
    SELECT grantee_user_id, grantee_book_id FROM public.book_grants WHERE revoked_at IS NULL
), unkeyed AS (
    UPDATE public.book_files f SET server_storage_key = NULL
    FROM live r
    WHERE f.user_id = r.grantee_user_id AND f.book_id = r.grantee_book_id AND f.server_storage_key IS NOT NULL
)
UPDATE public.books b
SET removed_at = COALESCE(b.removed_at, clock_timestamp()), cover_key = NULL, cover_updated_at = NULL, updated_at = clock_timestamp()
FROM live r
WHERE b.user_id = r.grantee_user_id AND b.id = r.grantee_book_id;

DROP INDEX public.ix_books_cover_key;
DROP INDEX public.ix_book_files_server_storage_key;
DROP TABLE public.book_grants;
