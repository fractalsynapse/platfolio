ALTER TABLE app_builds DROP CONSTRAINT app_builds_state_check;
ALTER TABLE app_builds ADD CONSTRAINT app_builds_state_check
  CHECK (state IN ('queued', 'dispatching', 'running', 'failed', 'uncertain', 'awaiting_artifacts', 'succeeded'));

DROP INDEX app_build_queue;
CREATE INDEX app_build_queue ON app_builds (team_id, next_check, id)
  WHERE state IN ('queued', 'dispatching', 'running') OR (state = 'awaiting_artifacts' AND document ? 'artifactReport');
