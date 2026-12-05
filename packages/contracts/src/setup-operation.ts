export type SetupAction = 'verify_mail' | 'initialize_vault' | 'unlock_vault' | 'migrate_vault_seal';
export const setupExecutionScope = (action: SetupAction) => action === 'verify_mail' ? 'mail' : 'vault';
export type SetupOperationInput = { id: string; actorId: string; action: SetupAction; requestKey: string; inputDigest: string;
  createdAt: string; expiresAt: string };
export type SetupOperation = SetupOperationInput & { state: 'applying' | 'succeeded' | 'failed' | 'uncertain'; finishedAt?: string };
export type SetupReservation = { created: boolean; operation: SetupOperation };
export interface SetupOperations {
  reserveSetupOperation(input: SetupOperationInput): Promise<SetupReservation | undefined>;
  readSetupOperation(id: string, actorId: string): Promise<SetupOperation | undefined>;
  latestSetupOperation(actorId: string, action: SetupAction): Promise<SetupOperation | undefined>;
  finishSetupOperation(id: string, state: 'succeeded' | 'failed' | 'uncertain', now: string): Promise<boolean>;
}
