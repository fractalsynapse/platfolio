import { createPrivateKey } from 'node:crypto';
import { validateResponse, type SpecDocument } from '../../../packages/api-contract/src/index.ts';
import { writeRunnerProof, type RunnerSchemas as Model } from '../../../packages/workspaces/src/server-runner-wire.ts';

const channel = '/api/v2/bridge/server-runners/';
export function runnerHttp(api: string, contract: SpecDocument, identity?: {
  hubId: string; teamId: string; runnerId: string; privateKey: string;
}) {
  const key = identity && createPrivateKey({ key: Buffer.from(identity.privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  return async <T>(name: string, endpoint: string, method: 'GET' | 'POST', options: { input?: object; requestKey?: string; code?: string } = {}) => {
    const path = channel + endpoint;
    const body = options.input ? JSON.stringify(options.input) : '';
    const proof = key && identity && writeRunnerProof({ method, path, body, ...(options.requestKey ? { requestKey: options.requestKey } : {}) },
      { hubId: identity.hubId, teamId: identity.teamId }, identity.runnerId, api, key);
    const credential = options.code ?? proof;
    if (!credential) throw new Error('Complete Server runner enrollment first');
    const response = await fetch(api + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(12_000), headers: {
        Authorization: 'Bearer ' + credential, ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.requestKey ? { 'Idempotency-Key': options.requestKey } : {}),
      }, ...(body ? { body } : {}),
    });
    if (response.status === 204) return;
    if (!response.ok) throw new Error('Hub returned ' + response.status + ' for ' + name);
    const value: unknown = await response.json();
    if (!validateResponse(contract, name, response.status, value).ok) throw new Error('Hub returned an invalid ' + name + ' response');
    return value as T;
  };
}

export const enrollmentPath = 'enrollment-challenges';
export type { Model };
