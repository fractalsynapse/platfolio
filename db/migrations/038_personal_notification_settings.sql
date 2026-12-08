CREATE TABLE personal_notification_settings (
  person_id text PRIMARY KEY REFERENCES persons(id) ON DELETE CASCADE,
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object')
);

CREATE TABLE personal_notification_requests (
  person_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  request_key text NOT NULL CHECK (request_key ~ '^[0-9a-f]{64}$'),
  intent text NOT NULL CHECK (intent ~ '^[0-9a-f]{64}$'),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  PRIMARY KEY (person_id, request_key)
);
