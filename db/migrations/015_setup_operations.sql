CREATE TABLE setup_operations (
  id uuid PRIMARY KEY,
  actor_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('verify_mail', 'initialize_vault', 'unlock_vault', 'migrate_vault_seal')),
  execution_scope text GENERATED ALWAYS AS (CASE WHEN action = 'verify_mail' THEN 'mail' ELSE 'vault' END) STORED,
  request_key text NOT NULL,
  input_digest text NOT NULL,
  state text NOT NULL CHECK (state IN ('applying', 'succeeded', 'failed', 'uncertain')),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  finished_at timestamptz,
  UNIQUE (actor_id, action, request_key)
);

CREATE UNIQUE INDEX setup_one_active_operation ON setup_operations (execution_scope) WHERE state = 'applying';
