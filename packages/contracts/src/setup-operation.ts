export type SetupAction = 'verify_mail' | 'initialize_vault' | 'unlock_vault' | 'migrate_vault_seal' | 'enroll_marketplace' |
  'provision_registry' | 'attach_registry' | 'enable_hub_sign_in' | 'disable_hub_sign_in';
const scopes = { verify_mail: 'mail', initialize_vault: 'vault', unlock_vault: 'vault', migrate_vault_seal: 'vault',
  enroll_marketplace: 'marketplace', provision_registry: 'registry', attach_registry: 'registry',
  enable_hub_sign_in: 'hub_sign_in', disable_hub_sign_in: 'hub_sign_in' } as const;
export const setupExecutionScope = (action: SetupAction) => scopes[action];
export type SetupPreference = { marketplace: boolean; registry: 'included' | 'existing'; registryConnectionId?: string };
export type SetupOperationInput = { id: string; actorId: string; action: SetupAction; requestKey: string; inputDigest: string;
  createdAt: string; expiresAt: string };
export type SetupOperation = SetupOperationInput & { state: 'applying' | 'succeeded' | 'failed' | 'uncertain'; finishedAt?: string };
export type SetupReservation = { created: boolean; operation: SetupOperation };
export interface SetupOperations {
  reserveSetupOperation(input: SetupOperationInput): Promise<SetupReservation | undefined>;
  readSetupOperation(id: string, actorId: string): Promise<SetupOperation | undefined>;
  latestSetupOperation(actorId: string, action: SetupAction, includeIncomplete?: boolean): Promise<SetupOperation | undefined>;
  finishSetupOperation(id: string, state: 'succeeded' | 'failed' | 'uncertain', now: string): Promise<boolean>;
  saveSetupPreference(actorId: string, requestKey: string, preference: SetupPreference): Promise<boolean>;
  readSetupPreference(actorId: string): Promise<SetupPreference | undefined>;
}
