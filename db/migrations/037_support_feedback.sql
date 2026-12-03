-- The hub uses handoff hashes and public proposals. Only the publisher's spoke writes reports.
CREATE TABLE support_grants (
    digest text PRIMARY KEY,
    project_id text NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('handoff', 'session')),
    origin text NOT NULL,
    expires_at timestamptz NOT NULL,
    grant_record jsonb NOT NULL
);
CREATE INDEX support_grants_expiry ON support_grants (expires_at);

CREATE TABLE support_reports (
    project_id text NOT NULL,
    id uuid NOT NULL,
    reporter text NOT NULL,
    submitted_at timestamptz NOT NULL,
    revision integer NOT NULL,
    report_record jsonb NOT NULL,
    PRIMARY KEY (project_id, id)
);
CREATE INDEX support_reports_project_recent ON support_reports (project_id, submitted_at DESC, id);
CREATE INDEX support_reports_submitter_recent ON support_reports (project_id, reporter, submitted_at DESC, id);

CREATE TABLE support_proposals (
    project_id text NOT NULL,
    id uuid NOT NULL,
    published_at timestamptz NOT NULL,
    proposal_record jsonb NOT NULL,
    PRIMARY KEY (project_id, id)
);
CREATE INDEX support_proposals_project_recent ON support_proposals (project_id, published_at DESC, id);
