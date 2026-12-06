import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';

type EmailEntry = components['schemas']['EmailEntry'];
type ProviderAddress = { email: string; primary: boolean; verified: boolean };
type EmailAction = 'add' | 'remove' | 'make-primary' | 'verify';
type Failure = { status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503; reason?: string; code?: 'verification_required' };
type Outcome = Failure | { status: 200; body: EmailEntry | components['schemas']['EmailEntryPage'] | { accepted: true } } | { status: 204 };

const normalize = (address: string) => address.trim().toLowerCase();

function project(personId: string, entry: ProviderAddress): EmailEntry {
  return { id: 'email-' + createHash('sha256').update(personId + '\0' + normalize(entry.email)).digest('hex'),
    address: entry.email, primary: entry.primary, verified: entry.verified };
}

async function readAddresses(response: Response): Promise<ProviderAddress[] | undefined> {
  const body = await response.json();
  if (typeof body !== 'object' || body === null || !('addresses' in body) || !Array.isArray(body.addresses)) return;
  if (body.addresses.every((entry): entry is ProviderAddress => entry && typeof entry.email === 'string'
    && typeof entry.primary === 'boolean' && typeof entry.verified === 'boolean')) return body.addresses;
}

export type KeycloakEmailSource = { issuer: string; backchannel?: string; fetcher?: typeof fetch };

export function operatorEmailSource({ issuer, jwksUri }: { issuer: string; jwksUri?: string }, fetcher?: typeof fetch): KeycloakEmailSource {
  const backchannel = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(issuer).hostname) && jwksUri
    ? new URL(jwksUri).origin : undefined;
  return { issuer, ...(backchannel ? { backchannel } : {}), ...(fetcher ? { fetcher } : {}) };
}

export function keycloakEmailRequest({ issuer, backchannel, fetcher = fetch }: KeycloakEmailSource) {
  const configured = new URL(issuer);
  return (credential: string, endpoint: string, payload?: object, timeoutMs = 7500) => {
    const url = new URL(configured.pathname.replace(/\/$/, '') + '/platfolio-account-email' + endpoint, backchannel ?? configured);
    return fetcher(url, {
      method: payload ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: { authorization: 'Bearer ' + credential, accept: 'application/json',
        ...(payload ? { 'content-type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
  };
}

export function keycloakEmails(source: KeycloakEmailSource) {
  const send = keycloakEmailRequest(source);
  function unavailable(response: Response): Failure {
    switch (response.status) {
      case 400: return { status: 400, reason: 'Use a valid address or a fresh verification link' };
      case 401: return { status: 401 };
      case 403: return { status: 403, reason: 'This operation is disabled by the installation’s identity settings' };
      case 409: return { status: 409, reason: 'That address is unavailable for this action' };
      case 429: return { status: 429, reason: 'Check your inbox before requesting another message' };
      default: return { status: 503, reason: 'Platfolio couldn’t access the installation’s identity or mail service' };
    }
  }
  async function addresses(personId: string, credential: string): Promise<Failure | { list: EmailEntry[] }> {
    const response = await send(credential, '/addresses');
    if (!response.ok) return unavailable(response);
    const data = await readAddresses(response);
    if (!data) return { status: 503 };
    return { list: data.map((entry) => project(personId, entry)) };
  }
  async function write(personId: string, credential: string, email: string, action: EmailAction, proof?: string):
    Promise<Failure | { updated: EmailEntry | undefined }> {
    const response = await send(credential, '/addresses', { action, email, ...(proof ? { code: proof } : {}) });
    if (!response.ok) return unavailable(response);
    const data = await readAddresses(response);
    if (!data) return { status: 503 };
    const changed = data.find((entry) => normalize(entry.email) === normalize(email));
    return { updated: changed ? project(personId, changed) : undefined };
  }
  return {
    addresses,
    async list(personId: string, credential: string, limit: number, cursor?: string): Promise<Outcome> {
      const result = await addresses(personId, credential);
      return 'list' in result ? { status: 200, body: paginateById(result.list, limit, cursor, ['emails', personId]) } : result;
    },
    async add(personId: string, credential: string, address: string): Promise<Outcome> {
      const found = await addresses(personId, credential);
      if (!('list' in found)) return found;
      const existing = found.list.find((entry) => normalize(entry.address) === normalize(address));
      if (existing) return { status: 200, body: existing };
      const result = await write(personId, credential, address, 'add');
      return 'updated' in result ? result.updated ? { status: 200, body: result.updated } : { status: 503 } : result;
    },
    async change(personId: string, credential: string, id: string, action: Exclude<EmailAction, 'add'>, proof?: string): Promise<Outcome> {
      const result = await addresses(personId, credential);
      if (!('list' in result)) return result;
      const entry = result.list.find((candidate) => candidate.id === id);
      if (!entry) return { status: 404 };
      if ((action === 'make-primary' && entry.primary) || (action === 'verify' && entry.verified)) {
        return { status: 200, body: entry };
      }
      if (action === 'make-primary' && !entry.verified) return { status: 422, code: 'verification_required', reason: 'Verify this address before making it primary' };
      if (action === 'remove' && entry.primary) return { status: 409, reason: 'Make another verified address primary first' };
      const changed = await write(personId, credential, entry.address, action, proof);
      if (!('updated' in changed)) return changed;
      if (action === 'remove') return { status: 204 };
      return changed.updated ? { status: 200, body: changed.updated } : { status: 503 };
    },
    async verification(personId: string, credential: string, id: string): Promise<Outcome> {
      const result = await addresses(personId, credential);
      if (!('list' in result)) return result;
      const entry = result.list.find((candidate) => candidate.id === id);
      if (!entry) return { status: 404 };
      if (entry.verified) return { status: 200, body: { accepted: true } };
      if (!entry.primary) {
        const dispatched = await write(personId, credential, entry.address, 'add');
        return 'updated' in dispatched ? { status: 200, body: { accepted: true } } : dispatched;
      }
      const dispatched = await send(credential, '', { action: 'verify-primary' });
      return dispatched.ok ? { status: 200, body: { accepted: true } } : unavailable(dispatched);
    },
    async passwordReset(personId: string, credential: string): Promise<Outcome> {
      const result = await addresses(personId, credential);
      if (!('list' in result)) return result;
      if (!result.list.some((entry) => entry.primary && entry.verified)) {
        return { status: 409, code: 'verification_required', reason: 'Verify your primary email before requesting a reset' };
      }
      const dispatched = await send(credential, '', { action: 'reset-password' });
      return dispatched.ok ? { status: 200, body: { accepted: true } } : unavailable(dispatched);
    },
  };
}
