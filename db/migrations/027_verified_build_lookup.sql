CREATE INDEX app_verified_build_lookup ON app_builds
  (team_id, app_id, environment, (document->>'pinDigest'), (document->>'updatedAt') DESC, id DESC)
  WHERE state = 'succeeded';
