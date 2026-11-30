CREATE TABLE marketplace_release_pins (
  instance_id text NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  environment text NOT NULL CHECK (environment IN ('staging', 'production')),
  evidence jsonb NOT NULL,
  PRIMARY KEY (instance_id, environment)
);

CREATE TABLE marketplace_release_updates (
  id uuid PRIMARY KEY,
  instance_id text NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  environment text NOT NULL CHECK (environment IN ('staging', 'production')),
  idempotency_key uuid NOT NULL,
  record jsonb NOT NULL,
  UNIQUE (instance_id, idempotency_key)
);

CREATE UNIQUE INDEX marketplace_release_updates_pending
  ON marketplace_release_updates (instance_id, environment)
  WHERE record -> 'operation' ->> 'state' = 'recorded';

-- Legacy receipts and plans stay in place. The private API adopts a pin after provider read-back.
