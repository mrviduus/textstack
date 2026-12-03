-- 0020_derived_friends_and_grants — friends and book grants are read from friend_requests and books (#1777)
--
-- What:  Three indexes for the code that no longer names friendships or book_grants.
--        1. First, a pair with more than one accepted request keeps its oldest (by decided_at); the others become
--           'cancelled' and keep their decided_at. Then ix_friend_requests_pair_accepted: one accepted request per
--           pair, in either direction. An accepted request is the friendship.
--        2. ix_books_grant_owner_book_id: every granted book of an owner's book (the revoke on removal).
--        3. ix_books_grant_owner_book_id_user_id, unique: the live granted books of an owner's book, one per friend
--           (the limit of 5, "can read", the companions). A grant is the friend's books row with
--           origin = {kind: grant, ownerUserId, ownerBookId}.
-- Why:   a fact is stored once (#1777, slice S4). friendships repeats the accepted requests; book_grants repeats the
--        grantee's books row. The unique index also closes the race of two parallel accepts of one pair.
-- Issue: https://github.com/mrviduus/textstack/issues/1777
-- Compatibility: the dedupe and three indexes. The running Api still writes friendships and book_grants in the
--        deploy window, and it also writes the accepted request and the friend's books row that the new code reads.
--        The tables drop one deploy later (S4b). In the window, the old Api's accept could hit
--        ix_friend_requests_pair_accepted only for a second accepted request of one pair (a race), and its grant
--        could hit ix_books_grant_owner_book_id_user_id only for a second live grant of one book to one friend. Both
--        are refused (an error), not stored twice. Production has 0 friendships and 0 grants, so the window is
--        accepted. The Api counts this file for readiness, so /me/v2 answers 503
--        until it is applied; compose runs the migrator first.
-- Down:  0020_derived_friends_and_grants.down.sql copies the friends and grants the new code made back into
--        friendships and book_grants (the code before this slice reads them), then drops the three indexes. The
--        requests cancelled here stay cancelled (the pair stays friends through its oldest accepted request).

UPDATE public.friend_requests r SET status = 'cancelled'
WHERE r.status = 'accepted' AND EXISTS (
    SELECT FROM public.friend_requests o
    WHERE o.status = 'accepted'
      AND least(o.from_user_id, o.to_user_id) = least(r.from_user_id, r.to_user_id)
      AND greatest(o.from_user_id, o.to_user_id) = greatest(r.from_user_id, r.to_user_id)
      AND (o.decided_at, o.created_at, o.id) < (r.decided_at, r.created_at, r.id));

CREATE UNIQUE INDEX ix_friend_requests_pair_accepted ON public.friend_requests
    (least(from_user_id, to_user_id), greatest(from_user_id, to_user_id)) WHERE status = 'accepted';

CREATE INDEX ix_books_grant_owner_book_id ON public.books ((origin->>'ownerBookId'))
    WHERE origin->>'kind' = 'grant';
CREATE UNIQUE INDEX ix_books_grant_owner_book_id_user_id ON public.books ((origin->>'ownerBookId'), user_id)
    WHERE origin->>'kind' = 'grant' AND removed_at IS NULL;

COMMENT ON TABLE public.friendships IS
    'Friends. Not used: two accounts are friends while the pair has an accepted friend_requests row (0020). Drops in S4b.';
COMMENT ON TABLE public.book_grants IS
    'Friends. Not used: a grant is the friend''s books row with origin kind grant (0020). Drops in S4b.';
