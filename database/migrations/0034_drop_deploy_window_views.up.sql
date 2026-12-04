-- 0034_drop_deploy_window_views — the 13 views of 0033 go (#1783 S9b)
--
-- What:  DROP VIEW public.<table> for the 13 app tables. 0033 left them for its deploy window.
-- Why:   the running Api (S9, PR #1814) names every schema, and its connections take the search_path of 0033
--        (domain schemas first). Nothing reads public.<table> any more.
-- Issue: https://github.com/mrviduus/textstack/issues/1813
-- Compatibility: the running Api names no view. The Api counts this file for readiness, so /me/v2 answers 503
--        until it is applied; compose runs the migrator first.
-- Down:  0034_drop_deploy_window_views.down.sql creates the views again, as 0033 did.

-- Wait for a lock 10 s at most, then fail (run the deploy again), as 0033 does.
SET LOCAL lock_timeout = '10s';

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
