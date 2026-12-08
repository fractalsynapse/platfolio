CREATE INDEX app_deployment_team_history ON app_deployments (team_id, (document->>'createdAt') DESC, id DESC);
CREATE INDEX app_build_team_history ON app_builds (team_id, (document->>'createdAt') DESC, id DESC);
