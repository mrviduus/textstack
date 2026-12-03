-- 0018_drop_eval_runs — the eval scores table goes: nothing writes or reads it (#1777)
--
-- What:  DROP TABLE public.eval_runs, with its rows.
-- Why:   the admin AI Quality page that read it is gone (M6 D2). The eval suite returns its scores to the
--          caller and stores none. No code, tool or test names the table.
-- Issue: https://github.com/mrviduus/textstack/issues/1777
-- Compatibility: no live code names eval_runs, so the running Api is safe in the deploy window. The Api
--                counts this file for readiness, so /me/v2 answers 503 until it is applied; compose runs
--                the migrator before api and worker.
-- Down:  0018_drop_eval_runs.down.sql recreates the table EMPTY, as 0000 left it. Its rows are lost; they
--        come back only from a backup taken before this ran (deploy.yml dumps one first).

DROP TABLE public.eval_runs;
