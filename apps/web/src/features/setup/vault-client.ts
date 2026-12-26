export { decryptVaultRecovery, encryptVaultHandoff, makeVaultOwnerKey, verifyVaultOwnerKeyPair } from '@platfolio/workspaces/recovery-crypto';
export function openProgress(progress: string) { window.location.assign(progress); }
