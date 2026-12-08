DROP INDEX setup_one_active_operation;
ALTER TABLE setup_operations DROP COLUMN execution_scope, DROP CONSTRAINT setup_operations_action_check;
ALTER TABLE setup_operations
  ADD CONSTRAINT setup_operations_action_check CHECK (action IN (
    'verify_mail', 'initialize_vault', 'unlock_vault', 'migrate_vault_seal', 'enroll_marketplace', 'provision_registry',
    'attach_registry', 'enable_hub_sign_in', 'disable_hub_sign_in'
  )),
  ADD COLUMN execution_scope text GENERATED ALWAYS AS (
    CASE action WHEN 'verify_mail' THEN 'mail' WHEN 'enroll_marketplace' THEN 'marketplace'
      WHEN 'provision_registry' THEN 'registry' WHEN 'attach_registry' THEN 'registry'
      WHEN 'enable_hub_sign_in' THEN 'hub_sign_in' WHEN 'disable_hub_sign_in' THEN 'hub_sign_in' ELSE 'vault' END
  ) STORED;
CREATE UNIQUE INDEX setup_one_active_operation ON setup_operations (execution_scope) WHERE state = 'applying';
