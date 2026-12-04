-- 0032_drop_oauth_and_device_tables — the last three identity tables of ADR-038 go (#1783 S8)
--
-- What:  DROP TABLE public.oauth_clients, public.oauth_authorization_requests and public.device_authorizations.
-- Why:   no code names them. An OAuth request, a code and a registered client id are signed tokens since S7a
--        (0030, PR #1808); a device login is a sessions row since S7b (0031, PR #1810). 16 → 13 tables.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Final sync: none. A device login of the deploy window that is still in the old table lives 600 s; the device
--        asks for a new code. An OAuth request in the old table is not read since S7a.
-- Compatibility: the running Api (S7b) does not name the three tables. The Api counts this file for readiness, so
--        /me/v2 answers 503 until it is applied; compose runs the migrator first.
-- Down:  0032_drop_oauth_and_device_tables.down.sql recreates the three tables EMPTY, as 0002 left them. The S7b
--        code does not read them, so nothing is lost.

DROP TABLE public.oauth_clients;
DROP TABLE public.oauth_authorization_requests;
DROP TABLE public.device_authorizations;
