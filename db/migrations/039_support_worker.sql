-- Durable private triage and publication records. Intake reports remain the source of input events.
CREATE TABLE support_agent_work (
    project_id text NOT NULL,
    id uuid NOT NULL,
    revision integer NOT NULL,
    record jsonb NOT NULL,
    PRIMARY KEY (project_id, id)
);
CREATE INDEX support_agent_work_inputs ON support_agent_work USING gin ((record -> 'inputs') jsonb_path_ops);
