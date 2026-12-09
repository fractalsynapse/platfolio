ALTER TABLE workspace_reviews
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX workspace_deployment_reviews_by_actor
  ON workspace_reviews (team_id, actor_id, created_at DESC, id DESC)
  WHERE document->>'kind' = 'deployment' AND completed_at IS NULL;
