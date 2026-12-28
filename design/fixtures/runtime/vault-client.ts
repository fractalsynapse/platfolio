// Only the offline island uses these example files. Never accept or transmit real key material.
const example = { publicKey:'example-public', privateKey:'example-private' };
export async function makeVaultOwnerKey() { return example; }
export async function verifyVaultOwnerKeyPair(publicKey:string,privateKey:string) {
  if (publicKey!==example.publicKey || privateKey!==example.privateKey) throw new Error('Use the example owner file');
}
export async function decryptVaultRecovery(privateKey:string,recovery:string) {
  if (privateKey!==example.privateKey || recovery!=='example-recovery') throw new Error('Use the example recovery file');
  return 'example';
}
export async function encryptVaultHandoff(_worker:string,action:string) { return 'example-'+action; }
export function openProgress(progress:string) {
  const base = location.pathname.split('/dashboard/')[0];
  location.assign(base+progress);
}
