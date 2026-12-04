-- 0033_domain_schemas — the 13 app tables move into 6 domain schemas (ADR-039, #1783 S9)
--
-- What:  1. CREATE SCHEMA identity, reading, words, social, assistant, ops.
--        2. ALTER TABLE … SET SCHEMA for the 13 tables, and ALTER FUNCTION is_locator SET SCHEMA reading. A move
--           keeps the rows, indexes, constraints, FKs and comments; no row is copied. A CHECK keeps its function
--           by its id.
--        3. The database search_path: identity, reading, words, social, assistant, ops, public. The code names every schema; the search_path is a safety net for
--           psql and old scripts. public comes last, so a bare name finds the table, not a view of step 4.
--        4. A view in public for each table, with the old name, for the deploy window.
-- Why:   the database shows the domains that own the tables (ADR-039). schema_migrations stays in public.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api (S8) names the tables with no schema. Its open connections keep the old
--        search_path (public), so they find the views of step 4: simple views, so Postgres writes through them.
--        Its new connections take the new search_path and find the tables. The views drop in 0034, one deploy
--        later. The Api counts this file for readiness, so /me/v2 answers 503 until it is applied; compose runs
--        the migrator first.
-- Down:  0033_domain_schemas.down.sql drops the views, moves every table and is_locator back to public, resets
--        the search_path and drops the schemas. No row moves.
--        Rollback order: CODE FIRST, then the schema (the reverse of the usual rule). The S8 Api names no schema,
--        so it works on this schema through the search_path; this code names the schemas, so it fails on 0032.

-- The running Api holds row locks: wait for them 10 s at most, then fail (the deploy stops; run it again)
-- rather than queue every new query behind this file.
SET LOCAL lock_timeout = '10s';
-- All 13 locks in one statement first: one wait, in one order, and no table held while the next one waits.
LOCK TABLE public.users, public.sessions, public.books, public.book_files, public.reading_state, public.reading_sessions,
    public.annotations, public.vocabulary_words, public.friend_requests, public.shared_chapters,
    public.discussion_checkpoints, public.book_insight, public.llm_traces IN ACCESS EXCLUSIVE MODE;

CREATE SCHEMA identity;
CREATE SCHEMA reading;
CREATE SCHEMA words;
CREATE SCHEMA social;
CREATE SCHEMA assistant;
CREATE SCHEMA ops;

ALTER TABLE public.users SET SCHEMA identity;
ALTER TABLE public.sessions SET SCHEMA identity;
ALTER TABLE public.books SET SCHEMA reading;
ALTER TABLE public.book_files SET SCHEMA reading;
ALTER TABLE public.reading_state SET SCHEMA reading;
ALTER TABLE public.reading_sessions SET SCHEMA reading;
ALTER TABLE public.annotations SET SCHEMA reading;
ALTER TABLE public.vocabulary_words SET SCHEMA words;
ALTER TABLE public.friend_requests SET SCHEMA social;
ALTER TABLE public.shared_chapters SET SCHEMA assistant;
ALTER TABLE public.discussion_checkpoints SET SCHEMA assistant;
ALTER TABLE public.book_insight SET SCHEMA assistant;
ALTER TABLE public.llm_traces SET SCHEMA ops;
ALTER FUNCTION public.is_locator(jsonb) SET SCHEMA reading;

DO $$
BEGIN
    EXECUTE format('ALTER DATABASE %I SET search_path = identity, reading, words, social, assistant, ops, public', current_database());
END $$;

-- The deploy window's views (dropped in 0034).
CREATE VIEW public.users AS SELECT * FROM identity.users;
CREATE VIEW public.sessions AS SELECT * FROM identity.sessions;
CREATE VIEW public.books AS SELECT * FROM reading.books;
CREATE VIEW public.book_files AS SELECT * FROM reading.book_files;
CREATE VIEW public.reading_state AS SELECT * FROM reading.reading_state;
CREATE VIEW public.reading_sessions AS SELECT * FROM reading.reading_sessions;
CREATE VIEW public.annotations AS SELECT * FROM reading.annotations;
CREATE VIEW public.vocabulary_words AS SELECT * FROM words.vocabulary_words;
CREATE VIEW public.friend_requests AS SELECT * FROM social.friend_requests;
CREATE VIEW public.shared_chapters AS SELECT * FROM assistant.shared_chapters;
CREATE VIEW public.discussion_checkpoints AS SELECT * FROM assistant.discussion_checkpoints;
CREATE VIEW public.book_insight AS SELECT * FROM assistant.book_insight;
CREATE VIEW public.llm_traces AS SELECT * FROM ops.llm_traces;
