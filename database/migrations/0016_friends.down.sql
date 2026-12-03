-- 0016_friends down: the friends and the requests go with their rows; no account is discoverable.
DROP TABLE public.friendships;
DROP TABLE public.friend_requests;
ALTER TABLE public.users DROP COLUMN discoverable;
