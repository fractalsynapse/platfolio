CREATE TABLE integration_artifacts (
  id text PRIMARY KEY,
  package_name text NOT NULL,
  package_version text NOT NULL,
  evidence jsonb NOT NULL,
  tarball bytea NOT NULL CHECK (octet_length(tarball) <= 16777216),
  bundle bytea NOT NULL CHECK (octet_length(bundle) <= 8388608),
  retained_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (package_name, package_version)
);

CREATE TABLE integration_publications (
  release_id text PRIMARY KEY REFERENCES integration_artifacts(id),
  publisher text NOT NULL,
  placement text NOT NULL CHECK (placement IN ('hub_and_spokes', 'spokes_only')),
  published_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz
);
CREATE INDEX integration_artifacts_catalog ON integration_artifacts (package_name, id);

CREATE TABLE integration_revisions (
  scope_key text NOT NULL,
  package_name text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  release_id text NOT NULL REFERENCES integration_artifacts(id),
  change_id text NOT NULL UNIQUE,
  intent jsonb NOT NULL,
  observation jsonb NOT NULL,
  PRIMARY KEY (scope_key, package_name, revision)
);

CREATE TABLE integration_validations (
  id text PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  actor_id text NOT NULL,
  request_key text NOT NULL,
  release_id text NOT NULL REFERENCES integration_artifacts(id),
  record jsonb NOT NULL,
  UNIQUE (team_id, actor_id, request_key)
);

CREATE TABLE integration_submissions (
  id text PRIMARY KEY,
  team_id text NOT NULL,
  actor_id text NOT NULL,
  request_key text NOT NULL,
  release_id text NOT NULL REFERENCES integration_artifacts(id),
  package_name text NOT NULL,
  package_version text NOT NULL,
  record jsonb NOT NULL,
  UNIQUE (team_id, actor_id, request_key)
);

CREATE TABLE integration_decisions (
  actor_id text NOT NULL,
  request_key text NOT NULL,
  submission_id text NOT NULL REFERENCES integration_submissions(id),
  intent jsonb NOT NULL,
  observation jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, request_key)
);
