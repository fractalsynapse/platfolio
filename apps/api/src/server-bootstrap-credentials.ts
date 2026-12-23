import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  serverOwnerFingerprint, type RunnerSchemas, type ServerOwnerSetupTrust, type WorkspaceBootstrapPurpose,
} from '../../../integrations/server/src/fleet/server-runner-wire.ts';

type State = RunnerSchemas['SpokeBootstrapAccessState'];
type Material = { state: 'available'; username: string; password: string } | { state: Exclude<State, 'available'> };
const unavailable = { state: 'unavailable' } as const;
const generatedPassword = /^[A-Za-z0-9_-]{48}$/;

export function serverBootstrapCredentials(root: string, trust: ServerOwnerSetupTrust, setupSecret: string,
    identityOrigin: string, request: typeof fetch) {
  const endpoint = new URL('/realms/platfolio/platfolio-account-email/', identityOrigin);
  const identity = (path: string, key: string | Buffer, purpose: string) => {
    const proof = createHmac('sha256', key).update(purpose).digest('base64url');
    return request(new URL(path, endpoint), {
      headers: { Authorization: 'Bearer ' + proof }, redirect: 'error', signal: AbortSignal.timeout(4000),
    });
  };

  async function owner(): Promise<Material> {
    const response = await identity('installation-owner-bootstrap', setupSecret, 'platfolio-server-owner-status-v1');
    if (!response.ok) return unavailable;
    const readback = await response.json() as { username?: string; temporaryPasswordActive?: boolean };
    if (!readback.username || serverOwnerFingerprint(readback.username) !== trust.owner ||
        typeof readback.temporaryPasswordActive !== 'boolean') return unavailable;
    if (!readback.temporaryPasswordActive) return { state: 'complete' };
    const password = (await readFile(join(root, 'owner'), 'utf8')).trim();
    return generatedPassword.test(password) ? { state: 'available', username: readback.username, password } : unavailable;
  }

  async function administrator(): Promise<Material> {
    const { verifier, password } = JSON.parse(await readFile(join(root, 'identity_admin'), 'utf8')) as {
      verifier?: string; password?: string;
    };
    if (!verifier || !/^[A-Za-z0-9+/]{86}==$/.test(verifier)) return unavailable;
    const response = await identity('identity-administrator', Buffer.from(verifier, 'base64'), 'platfolio-identity-admin-status-v1');
    if (![200, 404].includes(response.status)) return unavailable;
    const readback = await response.json() as { temporaryPasswordActive?: boolean; managed?: boolean };
    if (response.status === 404) return readback.managed === false ? { state: 'unmanaged' } : unavailable;
    if (readback.temporaryPasswordActive === false) return { state: 'complete' };
    return readback.temporaryPasswordActive === true && password && generatedPassword.test(password)
      ? { state: 'available', username: 'admin', password } : unavailable;
  }

  return {
    read(purpose: WorkspaceBootstrapPurpose) {
      return (purpose === 'owner' ? owner() : administrator()).catch(() => unavailable);
    },
  };
}
