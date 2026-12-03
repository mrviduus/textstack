-- 0020_derived_friends_and_grants down: the code before this slice reads friendships and book_grants, so the rows
-- the new code made only in friend_requests and books are copied back first. Then the three indexes go, and the
-- table comments of 0016 and 0017 come back. The requests the up file cancelled stay cancelled.
INSERT INTO public.friendships (user_a, user_b, created_at)
SELECT least(from_user_id, to_user_id), greatest(from_user_id, to_user_id), min(decided_at)
FROM public.friend_requests WHERE status = 'accepted'
GROUP BY 1, 2
ON CONFLICT DO NOTHING;

-- A grant the new code revoked is revoked in book_grants too.
UPDATE public.book_grants g SET revoked_at = b.removed_at
FROM public.books b
WHERE b.user_id = g.grantee_user_id AND b.id = g.grantee_book_id AND g.revoked_at IS NULL AND b.removed_at IS NOT NULL;

-- Only a grant whose owner's book still exists (the FK); a removed granted book comes back as a revoked grant.
-- A live one is added only when book_grants has no live grant of that book to that friend
-- (ix_book_grants_owner_book_id_grantee_user_id); the unique live index on books allows one per pair.
INSERT INTO public.book_grants (id, owner_user_id, owner_book_id, grantee_user_id, grantee_book_id, granted_at, revoked_at)
SELECT gen_random_uuid(), o.user_id, o.id, b.user_id, b.id, b.created_at, b.removed_at
FROM public.books b
JOIN public.books o ON o.id::text = b.origin->>'ownerBookId' AND o.user_id::text = b.origin->>'ownerUserId'
WHERE b.origin->>'kind' = 'grant'
  AND NOT EXISTS (SELECT FROM public.book_grants g WHERE g.grantee_user_id = b.user_id AND g.grantee_book_id = b.id)
  AND (b.removed_at IS NOT NULL OR NOT EXISTS (
      SELECT FROM public.book_grants g WHERE g.owner_book_id = o.id AND g.grantee_user_id = b.user_id AND g.revoked_at IS NULL));

DROP INDEX public.ix_books_grant_owner_book_id_user_id;
DROP INDEX public.ix_books_grant_owner_book_id;
DROP INDEX public.ix_friend_requests_pair_accepted;
COMMENT ON TABLE public.friendships IS
    'Friends. Two accounts that are friends: one row per pair, the smaller id in user_a.';
COMMENT ON TABLE public.book_grants IS
    'Friends. The owner of a book lets a friend read it: the grantee gets a books row that names the owner''s bytes. Revoke sets revoked_at.';
