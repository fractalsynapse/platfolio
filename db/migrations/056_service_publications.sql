ALTER TABLE service_drafts
  ADD COLUMN publication_plan_id uuid UNIQUE REFERENCES workspace_reviews(id),
  ADD COLUMN published_at timestamptz,
  ADD COLUMN release_id text,
  ADD CONSTRAINT service_publication_complete CHECK ((publication_plan_id IS NULL) = (published_at IS NULL));

CREATE INDEX service_discovery ON service_drafts (installation_id, id) WHERE published_at IS NOT NULL;
