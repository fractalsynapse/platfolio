CREATE TABLE marketplace_recovery_checkpoints (
  id uuid PRIMARY KEY,
  instance_id text NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  backup_id text NOT NULL,
  recorded_at timestamptz NOT NULL,
  checkpoint jsonb NOT NULL,
  UNIQUE (instance_id, backup_id)
);

CREATE INDEX marketplace_recovery_checkpoints_instance
  ON marketplace_recovery_checkpoints (instance_id, recorded_at DESC, id DESC);
