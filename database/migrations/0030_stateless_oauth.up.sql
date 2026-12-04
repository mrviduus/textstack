-- 0030_stateless_oauth — password_reset_tokens goes; a grant remembers the code it came from (ADR-038 decision C,
-- #1783 S7a)
--
-- What:  1. DROP TABLE public.password_reset_tokens. No final sync: a reset link is a signed token since S6 (PR #1806),
--           and no code reads or writes the table.
--        2. sessions.origin_code_hash: the hash of the OAuth code a grant came from, unique where set
--           (ix_sessions_origin_code_hash). The code is a signed token that nothing stores; this index spends it.
--        3. sessions.client_id becomes varchar(2048): a registered client id is a signed token too, and carries the
--           client's name and redirect URIs.
-- Why:   the OAuth request, the code and a registered client id need no rows (ADR-038 decision C).
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api (S6) does not name password_reset_tokens or the new column, and a wider column
--        takes its writes. A consent open at the deploy fails once; the client asks again. The Api counts this file
--        for readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0030_stateless_oauth.down.sql recreates password_reset_tokens EMPTY (a link of the old code is lost; the
--        reader asks again), drops the column and its index, and narrows client_id back (a longer id is cut: its
--        grant refreshes no more and the client connects again).

DROP TABLE public.password_reset_tokens;

ALTER TABLE public.sessions
    ADD COLUMN origin_code_hash varchar(128),
    ALTER COLUMN client_id TYPE varchar(2048);
CREATE UNIQUE INDEX ix_sessions_origin_code_hash ON public.sessions (origin_code_hash) WHERE origin_code_hash IS NOT NULL;
