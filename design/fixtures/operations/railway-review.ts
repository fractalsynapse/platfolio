import { createDecipheriv, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { appSecretPurpose, railwayWorkspaceReviewPurpose } from '../../../packages/workspaces/src/recovery-crypto.ts';
import type { World } from '../entities/world.ts';

// Synthetic worker. Never log or persist keys or decrypted values.
const workers = new WeakMap<World, ReturnType<typeof generate>>();
function generate() {
  return generateKeyPairSync('rsa', { modulusLength: 3072 });
}
export function workerPublicKey(state: World) {
  let pair = workers.get(state);
  if (!pair) workers.set(state, (pair = generate()));
  return pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
}

export function exampleReview(
  state: World,
  teamId: string,
  requestKey: string,
  action: string,
  envelope: string,
) {
  if (!requestKey || (action !== 'connect' && action !== 'replace')) return false;
  return matchesHandoff(state, railwayWorkspaceReviewPurpose({
    teamId, action, requestKey, installationId:state.session.installationId,
  }), envelope, 'example-only-workspace');
}

export function validAppSecret(state:World,address:Parameters<typeof appSecretPurpose>[0],envelope:string) {
  return !!address.requestKey && matchesHandoff(state,appSecretPurpose(address),envelope,'example-app-secret');
}

export function verifiedRegistrySample(state:World,body:Record<string,string>) {
  const {origin,repository,digest,encryptedHandoff}=body;
  return !!encryptedHandoff && origin==='https://registry.example' && repository==='workbench/web' &&
    digest==='sha256:'+'5'.repeat(64) && matchesHandoff(state,'platfolio-registry:attach',encryptedHandoff,
      JSON.stringify({origin,repository,digest,username:'example-reader',password:'synthetic-pull-only'}));
}

function matchesHandoff(state:World,purpose:string,envelope:string,expected:string) {
  const pair=workers.get(state);
  if (!pair || !expected) return false;
  try {
    const [version, wrapped, nonce, payload, extra] = envelope.split('.');
    if (version !== 'v1' || !wrapped || !nonce || !payload || extra !== undefined) return false;
    const key = privateDecrypt({ key: pair.privateKey, oaepHash: 'sha256' }, Buffer.from(wrapped, 'base64'));
    const bytes = Buffer.from(payload, 'base64');
    const iv = Buffer.from(nonce, 'base64');
    if (iv.length !== 12 || bytes.length <= 16) return false;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(bytes.subarray(-16));
    return (
      Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString() === expected
    );
  } catch {
    return false;
  }
}

// The production browser exercises its actual envelope implementation.
// The offline viewer accepts only its existing synthetic markers. Never let
// an encrypted session fall back to the offline adapter.
const recovery=new WeakMap<World,{ownerPublicKey:string;encryptedRecovery:string}>();
export function registerRecovery(state:World,ownerPublicKey:string,encryptedRecovery:string) {
  if (!state.owner || recovery.has(state) || !ownerPublicKey || !encryptedRecovery ||
      !['setup-vault','setup-recovery'].includes(state.scenario)) throw Error('Invalid local vault session');
  recovery.set(state,{ownerPublicKey,encryptedRecovery});
}
export function recoveryFile(state:World) {
  return recovery.get(state)?.encryptedRecovery ?? 'example-recovery';
}
export function validRecovery(state:World,action:string,envelope:string) {
  if (action!=='initialize' && action!=='unlock') return false;
  const record=recovery.get(state);
  if (!record) return envelope==='example-'+action;
  return matchesHandoff(state,'platfolio-vault:'+action,envelope,
    action==='initialize'?record.ownerPublicKey:'synthetic-local-recovery');
}
