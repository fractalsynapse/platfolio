import { createHmac, randomBytes } from 'node:crypto';
import { readBoundedBody } from '@platfolio/api-contract/avatars';
import { bindingCallback } from '../../contracts/src/service-binding-peer.ts';
import type { ServiceEnvironment } from '../../contracts/src/service-drafts.ts';

export type IdentitySuccessorTarget = ServiceEnvironment & {
  deploymentId: string;
  imageDigest: string;
  callback: string;
  active: { requestId: string; approvalId: string };
  candidate: { requestId: string; approvalId: string };
};
export type IdentitySuccessorCheck = { startedAt: string; expiresAt: string; readKey: string; challenge: string };
const windowMs = 15 * 60_000;
const keyPattern = /^[A-Za-z0-9_-]{43}$/;
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const verdicts = ['pending', 'verified', 'account_mismatch', 'role_mismatch'] as const;
type Verdict = typeof verdicts[number];

function challengeFor(target: IdentitySuccessorTarget, check: Omit<IdentitySuccessorCheck, 'challenge'>) {
  const { installationId, teamId, appId, environment, deploymentId, imageDigest, callback, active, candidate } = target;
  return createHmac('sha256', Buffer.from(check.readKey, 'base64url')).update(JSON.stringify([
    'platfolio-identity-successor-v1', installationId, teamId, appId, environment, deploymentId, imageDigest, callback,
    active.requestId, active.approvalId, candidate.requestId, candidate.approvalId, check.startedAt, check.expiresAt,
  ])).digest('base64url');
}

export function makeIdentitySuccessorCheck(target: IdentitySuccessorTarget, now = Date.now()): IdentitySuccessorCheck {
  if (!bindingCallback(target.callback) || !digestPattern.test(target.imageDigest) || target.active.requestId === target.candidate.requestId) {
    throw new Error('Use two reviewed bindings, the pinned image, and the exact application callback');
  }
  const check = { startedAt: new Date(now).toISOString(), expiresAt: new Date(now + windowMs).toISOString(),
    readKey: randomBytes(32).toString('base64url') };
  return { ...check, challenge: challengeFor(target, check) };
}

export async function readIdentitySuccessorProof(target: IdentitySuccessorTarget, check: IdentitySuccessorCheck, request: typeof fetch, now = Date.now) {
  const callback = bindingCallback(target.callback);
  const started = Date.parse(check.startedAt);
  const expires = Date.parse(check.expiresAt);
  const withinWindow = () => Number.isFinite(started) && Number.isFinite(expires) && started <= now() &&
    expires > now() && expires - started <= windowMs;
  if (!callback || !keyPattern.test(check.readKey) || !withinWindow() || check.challenge !== challengeFor(target, check)) return;
  try {
    const response = await request(new URL('/api/identity-transition', callback.origin).href, {
      headers: { authorization: 'Bearer ' + check.readKey, accept: 'application/json', 'cache-control': 'no-cache, no-store' },
      redirect: 'error', signal: AbortSignal.timeout(8_000),
    });
    const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    if (response.status !== 200 || response.redirected || contentType !== 'application/json') {
      await response.body?.cancel();
      return;
    }
    const bytes = await readBoundedBody(response.body, 1024);
    if (!bytes || !withinWindow()) return;
    const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!data || typeof data !== 'object' || Object.keys(data).length !== 3 || !('challenge' in data) || data.challenge !== check.challenge ||
        !('verdict' in data) || !verdicts.includes(data.verdict as Verdict) || !('observedAt' in data) || typeof data.observedAt !== 'string') return;
    const at = Date.parse(data.observedAt);
    if (!Number.isFinite(at) || new Date(at).toISOString() !== data.observedAt || at < started || at > Math.min(now() + 5000, expires)) return;
    return { verdict: data.verdict as Verdict, observedAt: data.observedAt };
  } catch { return; }
}
