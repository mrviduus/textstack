-- Undoes 0033_domain_schemas: the views go, every table and is_locator move back to public, the search_path
-- is reset (a search_path set on the database before 0033 is not kept), and the schemas go. No row moves.
-- Run it only after the code is back on S8 (PR #1812): that code names no schema. The S9 code names the schemas,
-- so it fails once this file has run.

DROP VIEW public.users;
DROP VIEW public.sessions;
DROP VIEW public.books;
DROP VIEW public.book_files;
DROP VIEW public.reading_state;
DROP VIEW public.reading_sessions;
DROP VIEW public.annotations;
DROP VIEW public.vocabulary_words;
DROP VIEW public.friend_requests;
DROP VIEW public.shared_chapters;
DROP VIEW public.discussion_checkpoints;
DROP VIEW public.book_insight;
DROP VIEW public.llm_traces;

ALTER TABLE identity.users SET SCHEMA public;
ALTER TABLE identity.sessions SET SCHEMA public;
ALTER TABLE reading.books SET SCHEMA public;
ALTER TABLE reading.book_files SET SCHEMA public;
ALTER TABLE reading.reading_state SET SCHEMA public;
ALTER TABLE reading.reading_sessions SET SCHEMA public;
ALTER TABLE reading.annotations SET SCHEMA public;
ALTER TABLE words.vocabulary_words SET SCHEMA public;
ALTER TABLE social.friend_requests SET SCHEMA public;
ALTER TABLE assistant.shared_chapters SET SCHEMA public;
ALTER TABLE assistant.discussion_checkpoints SET SCHEMA public;
ALTER TABLE assistant.book_insight SET SCHEMA public;
ALTER TABLE ops.llm_traces SET SCHEMA public;
ALTER FUNCTION reading.is_locator(jsonb) SET SCHEMA public;

DO $$
BEGIN
    EXECUTE format('ALTER DATABASE %I RESET search_path', current_database());
END $$;

DROP SCHEMA identity;
DROP SCHEMA reading;
DROP SCHEMA words;
DROP SCHEMA social;
DROP SCHEMA assistant;
DROP SCHEMA ops;
