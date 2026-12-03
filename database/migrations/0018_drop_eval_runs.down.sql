-- Undoes 0018_drop_eval_runs: the table back, EMPTY, as 0000 left it.

CREATE TABLE public.eval_runs (
    id uuid NOT NULL,
    feature varchar(64) NOT NULL,
    model_id varchar(128) NOT NULL,
    judge_model_id varchar(128) NOT NULL,
    score numeric(6,3) NOT NULL,
    n integer NOT NULL,
    breakdown_json jsonb,
    git_sha varchar(64),
    created_at timestamptz NOT NULL,
    run_type varchar(20) NOT NULL DEFAULT 'manual',
    CONSTRAINT pk_eval_runs PRIMARY KEY (id),
    CONSTRAINT ck_eval_runs_run_type CHECK (run_type IN ('manual', 'scheduled'))
);
CREATE INDEX ix_eval_runs_feature_created_at ON public.eval_runs (feature, created_at);
COMMENT ON TABLE public.eval_runs IS
    'Ops. One eval score of one feature and model, manual or scheduled.';
