ALTER TABLE service_drafts
  ADD COLUMN publication_started_at timestamptz;

UPDATE service_drafts SET publication_started_at = published_at WHERE published_at IS NOT NULL;

ALTER TABLE service_drafts
  DROP CONSTRAINT service_publication_complete,
  ADD CONSTRAINT service_publication_started CHECK ((publication_plan_id IS NULL) = (publication_started_at IS NULL)),
  ADD CONSTRAINT service_publication_complete CHECK (published_at IS NULL OR publication_started_at IS NOT NULL);
