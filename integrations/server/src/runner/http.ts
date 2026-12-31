import { createPrivateKey, type KeyObject } from 'node:crypto';
import { request as localRequest } from 'node:http';
import { validateResponse, type SpecDocument } from '@platfolio/api-contract';
import { writeFleetRunnerProof, writeInstallationRunnerProof, writeRunnerProof, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { paths } from './config.ts';
import { readNativeUpdatePart, type NativeUpdatePart } from '../fleet/native-update-artifact.ts';

const channel = '/api/v2/bridge/server-runners/';
type Identity = {
  hubId: string; teamId: string; runnerId: string; privateKey: string;
} | { privateKey: string; receipt: Pick<Model['ServerRunnerProfileReceipt'], 'scope' | 'targetId' | 'runnerId' | 'installProfileDigest'> };

export function runnerHttp(api: string, contract: SpecDocument, identity?: Identity) {
  const key = identity && createPrivateKey({ key: Buffer.from(identity.privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  return async <T>(name: string, endpoint: string, method: 'GET' | 'POST', options: { input?: object; requestKey?: string; code?: string } = {}) => {
    const path = channel + endpoint;
    const body = options.input ? JSON.stringify(options.input) : '';
    const target = { method, path, body, ...(options.requestKey ? { requestKey: options.requestKey } : {}) };
    const proof = key && identity && ('receipt' in identity ? writeInstallationRunnerProof(target, identity.receipt, api, key) :
      writeRunnerProof(target, { hubId: identity.hubId, teamId: identity.teamId }, identity.runnerId, api, key));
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

export function engineRequest(path: string, body?: string) {
  return new Promise<string>((resolve, reject) => {
    const request = localRequest({ socketPath: paths.socket, path, method: body ? 'POST' : 'GET', timeout: 12_000 }, response => {
      let result = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { result += chunk; if (result.length > 131072) request.destroy(new Error('Engine response limit exceeded')); });
      response.once('end', () => response.statusCode && response.statusCode < 300 ? resolve(result) : reject(new Error('Local runner engine is unavailable')));
    });
    request.once('error', reject);
    request.once('timeout', () => request.destroy(new Error('Local engine timed out')));
    request.end(body);
  });
}

export const enrollmentPath = 'enrollment-challenges';
export type { Model };

export class FleetHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('Fleet request failed with status ' + status);
    this.status = status;
  }
}

function fleetRunnerPath(binding: { fleetId: string; runnerId: string }) {
  return '/api/v2/bridge/extensions/server/fleets/' + encodeURIComponent(binding.fleetId) +
    '/runners/' + encodeURIComponent(binding.runnerId) + '/';
}

export function enrolledUpdateReader(api: string, binding: { fleetId: string; runnerId: string; bindingRevision: number },
  key: KeyObject, assignmentId: string, request: typeof fetch = fetch) {
  return async (pkg: Model['ServerRunnerNativePackage'], part: NativeUpdatePart) => {
    const url = new URL(fleetRunnerPath(binding) + 'updates/' + encodeURIComponent(assignmentId) + '/artifacts/' +
      encodeURIComponent(pkg.artifactDigest) + '/' + part, api);
    const proof = writeFleetRunnerProof({ method: 'GET', path: url.pathname, body: '' }, binding, api, key, Date.now());
    const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(125_000),
      headers: { Authorization: 'Bearer ' + proof } });
    if (!response.ok) {
      await response.body?.cancel();
      throw new FleetHttpError(response.status);
    }
    return readNativeUpdatePart(response, part);
  };
}

export function fleetRunnerHttp(api: string, contract: SpecDocument,
  binding: { fleetId: string; runnerId: string; bindingRevision: number }, key: KeyObject) {
  return async (name: string, endpoint: 'work' | 'claims' | 'observations' | 'plan' | 'recipe' | 'inputs',
    input?: object, requestKey?: string, review?: { placementId: string; signedAssignment: string; link?: string; authority?: string },
    onHeaders?: (headers: Headers) => void) => {
    const prefix = fleetRunnerPath(binding) + endpoint;
    const url = new URL(prefix, api);
    if (review) url.searchParams.set('placementId', review.placementId);
    if (review?.link && new URL(review.link).href !== url.href) throw new Error('The approved recipe link does not address this runner and lease');
    const path = url.pathname + url.search;
    const body = input ? JSON.stringify(input) : '';
    const method = input ? 'POST' : 'GET';
    const proof = writeFleetRunnerProof({ method, path, body, ...(requestKey ? { requestKey } : {}) }, binding, api, key, Date.now());
    const response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { authorization: 'Bearer ' + proof, ...(review ? { 'Platfolio-Placement-Lease': review.signedAssignment } : {}),
        ...(review?.authority ? { 'Platfolio-Fleet-Input-Authority': review.authority } : {}), ...(input ? { 'Content-Type': 'application/json' } : {}),
        ...(requestKey ? { 'Idempotency-Key': requestKey } : {}) }, ...(input ? { body } : {}) });
    if (!response.ok) throw new FleetHttpError(response.status);
    const value: unknown = await response.json();
    if (!validateResponse(contract, name, response.status, value).ok) throw new Error('Fleet returned a mismatched protocol response');
    onHeaders?.(response.headers);
    return value;
  };
}
