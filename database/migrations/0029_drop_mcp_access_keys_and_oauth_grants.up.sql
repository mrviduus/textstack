-- 0029_drop_mcp_access_keys_and_oauth_grants — the old key and grant tables go; keys and grants are sessions rows
-- since 0028 (ADR-038 decision A, #1783 S6)
--
-- What:  1. No final sync: 0028's triggers copied each insert and update of the old Api into sessions, in the
--           same transaction.
--        2. DROP VIEW public.user_refresh_tokens (0028's deploy-window name).
--        3. Drop the triggers mirror_to_sessions and their functions mirror_mcp_access_key(), mirror_oauth_grant().
--        4. DROP TABLE public.mcp_access_keys, public.oauth_grants.
-- Why:   a credential is stored once (ADR-038). No code names these objects since PR #1804.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api (S5) names only sessions, so the deploy window is safe. The Api counts this file
--        for readiness, so /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0029_drop_mcp_access_keys_and_oauth_grants.down.sql recreates both tables as 0028 left them, fills them
--        from sessions (kinds mcp_key and mcp_oauth), and recreates the view, the functions and the triggers.

DROP VIEW public.user_refresh_tokens;

DROP TRIGGER mirror_to_sessions ON public.oauth_grants;
DROP TRIGGER mirror_to_sessions ON public.mcp_access_keys;
DROP FUNCTION public.mirror_oauth_grant();
DROP FUNCTION public.mirror_mcp_access_key();

DROP TABLE public.oauth_grants;
DROP TABLE public.mcp_access_keys;
