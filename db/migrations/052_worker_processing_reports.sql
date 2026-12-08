CREATE TABLE worker_processing_reports (
  deployment_id uuid NOT NULL REFERENCES app_deployments(id) ON DELETE CASCADE,
  service text NOT NULL CHECK (length(service) BETWEEN 1 AND 128),
  observed_at timestamptz NOT NULL,
  ready boolean NOT NULL,
  completed_jobs bigint NOT NULL CHECK (completed_jobs BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (deployment_id, service)
);
