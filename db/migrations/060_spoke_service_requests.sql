CREATE TABLE spoke_service_requests (
  installation_id text NOT NULL,
  id text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
  team_id text NOT NULL REFERENCES teams(id),
  app_id uuid NOT NULL,
  environment text NOT NULL,
  service_id text NOT NULL,
  request_key text NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  PRIMARY KEY (installation_id, id),
  UNIQUE (installation_id, request_key),
  FOREIGN KEY (app_id, environment) REFERENCES app_environments(app_id, name)
);

CREATE INDEX spoke_service_requests_scope ON spoke_service_requests (installation_id, team_id, app_id, environment, direction, service_id);
CREATE INDEX spoke_service_requests_outbox ON spoke_service_requests (installation_id) WHERE document ? 'outbox';
