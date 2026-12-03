-- 0016_friends — readers on the book card, friend requests and friends (#1758)
--
-- What:  ALTER TABLE public.users ADD discoverable (off by default). CREATE TABLE public.friend_requests:
--        one request from one account to another, with the book it is about. CREATE TABLE public.friendships:
--        one row per pair of friends, the smaller id first.
-- Why:   the book card shows the discoverable readers of the book; a reader asks one to read together.
-- Issue: https://github.com/mrviduus/textstack/issues/1758
-- Compatibility: a new column with a default and two new tables. The running Api does not name them, so the
--        deploy window is safe.
-- Down:  0016_friends.down.sql drops the two tables with their rows and the column.

ALTER TABLE public.users ADD COLUMN discoverable boolean NOT NULL DEFAULT false;

CREATE TABLE public.friend_requests (
    id uuid NOT NULL,
    from_user_id uuid NOT NULL,
    to_user_id uuid NOT NULL,
    ol_work_key varchar(32),
    book_title varchar(500),
    status varchar(16) NOT NULL DEFAULT 'pending',
    created_at timestamptz NOT NULL DEFAULT now(),
    decided_at timestamptz,
    CONSTRAINT pk_friend_requests PRIMARY KEY (id),
    CONSTRAINT ck_friend_requests_status CHECK (status IN ('pending', 'accepted', 'cancelled')),
    CONSTRAINT ck_friend_requests_decided CHECK ((status = 'pending') = (decided_at IS NULL)),
    CONSTRAINT ck_friend_requests_not_self CHECK (from_user_id <> to_user_id),
    CONSTRAINT fk_friend_requests_users_from_user_id FOREIGN KEY (from_user_id)
        REFERENCES public.users (id) ON DELETE CASCADE,
    CONSTRAINT fk_friend_requests_users_to_user_id FOREIGN KEY (to_user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
-- One pending request per pair, in either direction.
CREATE UNIQUE INDEX ix_friend_requests_pair_pending ON public.friend_requests
    (least(from_user_id, to_user_id), greatest(from_user_id, to_user_id)) WHERE status = 'pending';
CREATE INDEX ix_friend_requests_from_user_id ON public.friend_requests (from_user_id);
CREATE INDEX ix_friend_requests_to_user_id ON public.friend_requests (to_user_id);
COMMENT ON TABLE public.friend_requests IS
    'Friends. A request from one account to another to read a book together: pending, then accepted or cancelled.';

CREATE TABLE public.friendships (
    user_a uuid NOT NULL,
    user_b uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_friendships PRIMARY KEY (user_a, user_b),
    CONSTRAINT ck_friendships_order CHECK (user_a < user_b),
    CONSTRAINT fk_friendships_users_user_a FOREIGN KEY (user_a)
        REFERENCES public.users (id) ON DELETE CASCADE,
    CONSTRAINT fk_friendships_users_user_b FOREIGN KEY (user_b)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE INDEX ix_friendships_user_b ON public.friendships (user_b);
COMMENT ON TABLE public.friendships IS
    'Friends. Two accounts that are friends: one row per pair, the smaller id in user_a.';
