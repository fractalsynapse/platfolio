CREATE TABLE notification_signals (
  id text PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  observed_at timestamptz NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  resolved boolean NOT NULL DEFAULT false
);
CREATE INDEX notification_signals_team_time ON notification_signals (team_id, observed_at DESC, id DESC);

CREATE TABLE notification_inbox_items (
  person_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  signal_id text NOT NULL REFERENCES notification_signals(id) ON DELETE CASCADE,
  is_read boolean NOT NULL DEFAULT false,
  PRIMARY KEY (person_id, signal_id)
);

CREATE TABLE notification_inbox_requests (
  person_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  signal_id text NOT NULL REFERENCES notification_signals(id) ON DELETE CASCADE,
  request_key text NOT NULL CHECK (request_key ~ '^[0-9a-f]{64}$'),
  is_read boolean NOT NULL,
  PRIMARY KEY (person_id, signal_id, request_key)
);

CREATE TABLE app_availability_checks (
  team_id text NOT NULL,
  app_id uuid NOT NULL,
  environment text NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  FOREIGN KEY (app_id, environment) REFERENCES app_environments(app_id, name) ON DELETE CASCADE,
  PRIMARY KEY (team_id, app_id, environment)
);
