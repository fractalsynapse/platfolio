-- Private spoke mapping. Issue coordinates and matching inputs do not enter the hub projection.
CREATE TABLE support_cases (
    project_id text NOT NULL,
    id uuid NOT NULL,
    repository_id bigint NOT NULL,
    issue_number bigint,
    record jsonb NOT NULL,
    PRIMARY KEY (project_id, id),
    UNIQUE (project_id, repository_id, issue_number)
);
