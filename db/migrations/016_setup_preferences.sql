DROP INDEX setup_one_active_operation;
ALTER TABLE setup_operations DROP COLUMN execution_scope, DROP CONSTRAINT setup_operations_action_check;
ALTER TABLE setup_operations
  ADD CONSTRAINT setup_operations_action_check CHECK (action IN ('verify_mail', 'initialize_vault', 'unlock_vault', 'migrate_vault_seal', 'enroll_marketplace')),
  ADD COLUMN execution_scope text GENERATED ALWAYS AS (
    CASE action WHEN 'verify_mail' THEN 'mail' WHEN 'enroll_marketplace' THEN 'marketplace' ELSE 'vault' END
  ) STORED;
CREATE UNIQUE INDEX setup_one_active_operation ON setup_operations (execution_scope) WHERE state = 'applying';

CREATE TABLE setup_preferences (
  ordinal bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  preference jsonb NOT NULL,
  UNIQUE (actor_id, request_key)
);
CREATE INDEX setup_preferences_latest ON setup_preferences (actor_id, ordinal DESC);
