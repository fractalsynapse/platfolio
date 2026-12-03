-- Declarative definitions and bounded run records live on the publisher spoke.
CREATE TABLE agent_configuration (
    project_id text PRIMARY KEY,
    revision integer NOT NULL CHECK (revision > 0),
    yaml text NOT NULL
);

CREATE TABLE agent_runs (
    project_id text NOT NULL,
    id uuid NOT NULL,
    batch_key text NOT NULL,
    input_keys text[] NOT NULL,
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    finished_at timestamptz,
    record jsonb NOT NULL,
    PRIMARY KEY (project_id, id)
);
CREATE INDEX agent_runs_recent ON agent_runs (project_id, started_at DESC);
CREATE INDEX agent_runs_batch ON agent_runs (project_id, batch_key, started_at DESC);
CREATE INDEX agent_runs_active ON agent_runs (project_id) WHERE finished_at IS NULL;
