CREATE TABLE support_attachments (
  project_id text NOT NULL,
  id uuid NOT NULL,
  reporter text NOT NULL,
  origin text NOT NULL,
  request_key text NOT NULL,
  report_id uuid,
  expires_at timestamptz NOT NULL,
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 8388608),
  PRIMARY KEY (project_id,id),
  UNIQUE (project_id,reporter,origin,request_key),
  FOREIGN KEY (project_id,report_id) REFERENCES support_reports(project_id,id)
);

CREATE INDEX support_staged_attachments ON support_attachments (project_id,reporter,origin,expires_at)
  WHERE report_id IS NULL;
