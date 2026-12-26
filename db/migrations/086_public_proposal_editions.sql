-- Older summaries stay readable. Only explicitly reviewed documents become editions.
CREATE TABLE public_proposal_editions (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  published_at timestamptz NOT NULL,
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  PRIMARY KEY (project_id, proposal_id, revision),
  UNIQUE (project_id, proposal_id, id),
  FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals(project_id, id)
);
