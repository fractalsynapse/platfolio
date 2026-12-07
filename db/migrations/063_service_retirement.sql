ALTER TABLE service_drafts
  ADD COLUMN retirement_plan_id uuid UNIQUE REFERENCES workspace_reviews(id),
  ADD COLUMN retirement_started_at timestamptz,
  ADD COLUMN retired_at timestamptz,
  ADD CONSTRAINT service_retirement_started CHECK (
    (retirement_plan_id IS NULL) = (retirement_started_at IS NULL)
    AND (retirement_plan_id IS NULL OR published_at IS NOT NULL)
    AND (retired_at IS NULL OR retirement_plan_id IS NOT NULL)
  );
