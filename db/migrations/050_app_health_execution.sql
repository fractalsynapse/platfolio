ALTER TABLE workspace_reviews ADD COLUMN app_health_execution jsonb;

CREATE INDEX app_health_by_deployment ON workspace_reviews
  (team_id, (document->>'appId'), (document->>'environment'), (document->>'deploymentId'), (app_health_execution->>'observedAt'))
  WHERE document->>'kind' = 'app-health' AND app_health_execution IS NOT NULL;
