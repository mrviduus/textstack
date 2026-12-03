-- Undoes 0021_drop_1777_leftovers: the four tables and the column come back as 0020 left them. friendships,
-- book_grants and telegram_links are filled from the facts the new code keeps (friend_requests, books, users), so
-- the code before #1777 reads the same friends, grants and chats. admin_settings comes back EMPTY and review_json
-- NULL: their old rows come back only from a backup taken before 0021 ran.

-- 4. Friends and grants, as 0016 and 0017 made them, with the table comments of 0020.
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
    'Friends. Not used: two accounts are friends while the pair has an accepted friend_requests row (0020). Drops in S4b.';

INSERT INTO public.friendships (user_a, user_b, created_at)
SELECT least(from_user_id, to_user_id), greatest(from_user_id, to_user_id), min(decided_at)
FROM public.friend_requests WHERE status = 'accepted'
GROUP BY 1, 2;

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
CREATE UNIQUE INDEX ix_book_grants_owner_book_id_grantee_user_id ON public.book_grants (owner_book_id, grantee_user_id)
    WHERE revoked_at IS NULL;
CREATE INDEX ix_book_grants_owner_user_id ON public.book_grants (owner_user_id);
CREATE INDEX ix_book_grants_grantee_user_id_grantee_book_id ON public.book_grants (grantee_user_id, grantee_book_id);
COMMENT ON TABLE public.book_grants IS
    'Friends. Not used: a grant is the friend''s books row with origin kind grant (0020). Drops in S4b.';

-- A granted book whose owner's book still exists (the FK); a removed one comes back as a revoked grant. The live
-- ones are unique per book and friend already (ix_books_grant_owner_book_id_user_id).
INSERT INTO public.book_grants (id, owner_user_id, owner_book_id, grantee_user_id, grantee_book_id, granted_at, revoked_at)
SELECT gen_random_uuid(), o.user_id, o.id, b.user_id, b.id, b.created_at, b.removed_at
FROM public.books b
JOIN public.books o ON o.id::text = b.origin->>'ownerBookId' AND o.user_id::text = b.origin->>'ownerUserId'
WHERE b.origin->>'kind' = 'grant';

-- 3. The Telegram chats and link codes, as 0015 made the table, with the comment of 0019.
CREATE TABLE public.telegram_links (
    user_id uuid NOT NULL,
    code_hash varchar(64),
    code_expires_at timestamptz,
    chat_id bigint,
    linked_at timestamptz,
    CONSTRAINT pk_telegram_links PRIMARY KEY (user_id),
    CONSTRAINT ck_telegram_links_code CHECK ((code_hash IS NULL) = (code_expires_at IS NULL)),
    CONSTRAINT ck_telegram_links_chat CHECK ((chat_id IS NULL) = (linked_at IS NULL)),
    CONSTRAINT fk_telegram_links_users_user_id FOREIGN KEY (user_id)
        REFERENCES public.users (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_telegram_links_code_hash ON public.telegram_links (code_hash) WHERE code_hash IS NOT NULL;
COMMENT ON TABLE public.telegram_links IS
    'Identity. Not used: the Telegram chat and link code are users.telegram_* since 0019. Drops in 0020.';

INSERT INTO public.telegram_links (user_id, code_hash, code_expires_at, chat_id, linked_at)
SELECT id, telegram_code_hash, telegram_code_expires_at, telegram_chat_id, telegram_linked_at
FROM public.users
WHERE telegram_code_hash IS NOT NULL OR telegram_chat_id IS NOT NULL;

-- 2. The runtime settings, EMPTY, as 0000 left the table.
CREATE TABLE public.admin_settings (
    key varchar(100) NOT NULL,
    value varchar(500) NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT pk_admin_settings PRIMARY KEY (key)
);
COMMENT ON TABLE public.admin_settings IS
    'Ops. One runtime setting edited from the admin panel.';

-- 1. The chapter review column, NULL, with its CHECK of 0001 and the comment of 0000.
ALTER TABLE public.book_insight ADD COLUMN review_json jsonb;
ALTER TABLE public.book_insight
    ADD CONSTRAINT ck_book_insight_review_chapter CHECK (review_json IS NULL OR chapter_slug IS NOT NULL);
COMMENT ON TABLE public.book_insight IS
    'Discussion. An assistant conclusion about a book or chapter, or a chapter review (ADR-016); one per book and chapter.';
