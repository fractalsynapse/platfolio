import { createDecipheriv, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { railwayWorkspaceReviewPurpose } from '../../../packages/workspaces/src/recovery-crypto.ts';
import type { World } from '../entities/world.ts';

// Synthetic worker. The private key never leaves this process and plaintext is
// used only for a comparison against the fixed, harmless example.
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
  const pair = workers.get(state);
  if (!pair || !requestKey || (action !== 'connect' && action !== 'replace')) return false;
  try {
    const [version, wrapped, nonce, payload, extra] = envelope.split('.');
    if (version !== 'v1' || !wrapped || !nonce || !payload || extra !== undefined) return false;
    const key = privateDecrypt({ key: pair.privateKey, oaepHash: 'sha256' }, Buffer.from(wrapped, 'base64'));
    const bytes = Buffer.from(payload, 'base64');
    const iv = Buffer.from(nonce, 'base64');
    if (iv.length !== 12 || bytes.length <= 16) return false;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(
      Buffer.from(
        railwayWorkspaceReviewPurpose({
          teamId,
          action,
          requestKey,
          installationId: state.session.installationId,
        }),
      ),
    );
    decipher.setAuthTag(bytes.subarray(-16));
    return (
      Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString() ===
      'example-only-workspace'
    );
  } catch {
    return false;
  }
}
