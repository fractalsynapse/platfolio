import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import { AppAccessDeliveryClaimSchema, AppAccessGrantObservationSchema, AppAccessGrantPageSchema, AppAccessInviteResultSchema, appAccessAuthorityPath, appAccessAuthoritySignature,
  appAccessProofHeader, verifyAppAccessAuthoritySignature, type AppAccessAuthorityBinding, type AppAccessGrantIntent } from '../packages/contracts/src/app-access-authority.ts';

export const unverifiedInviteeName = 'starter-unverified';
export type FixtureAppBinding = AppAccessAuthorityBinding & { secret: string };
type Person = { name: string; password: string; subject: string };

export function appAccessRequest(app: string, binding: FixtureAppBinding) {
  return async (intent: AppAccessGrantIntent, select = binding, auth = select) => {
    const attempt = { ...intent, nonce: randomBytes(32).toString('base64url'), expiresAt: new Date(Date.now() + 30_000).toISOString() };
    const body = JSON.stringify(attempt);
    const response = await fetch(app + appAccessAuthorityPath, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', [appAccessProofHeader]: appAccessAuthoritySignature(auth.secret, auth, attempt, 'request', body) } });
    if (response.status === 404) return { error: 'not_found' };
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.ok(verifyAppAccessAuthoritySignature(select.secret, select, attempt, 'response', text, response.headers.get(appAccessProofHeader)));
    return JSON.parse(text) as unknown;
  };
}

export async function verifyAppInvitations(input: { app: string; binding: FixtureAppBinding; browser: Browser; member: Person; another: Person;
  unverified: Person; sibling: FixtureAppBinding; enter: (page: Page, issuer: string, person: Person, match: (url: URL) => boolean) => Promise<void>;
  restart: (binding: FixtureAppBinding) => Promise<void> }) {
  const { app, binding, browser, enter, member, another, unverified, sibling, restart } = input;
  const call = appAccessRequest(app, binding);
  const create = (person: Person) => ({ action: 'invite' as const, address: person.name + '@example.test', role: 'app-member', idempotencyKey: randomUUID() });
  const requested = create(member);
  const list = { action: 'list' as const, limit: 25 };
  assert.deepEqual(await call(list, binding, sibling), { error: 'not_found' });
  assert.deepEqual(await call(requested), await call(requested));
  const retries = await Promise.all(Array.from({ length: 4 }, () => call(requested)));
  const { grant } = AppAccessInviteResultSchema.parse(retries[0]);
  const inspect = { action: 'inspect_grant' as const, id: grant.id };
  const beforeAcceptance = AppAccessGrantObservationSchema.parse(await call(inspect));
  assert.ok(retries.every((result) => AppAccessInviteResultSchema.parse(result).grant.id === grant.id));
  assert.deepEqual(await call({ ...requested, address: 'different@example.test' }), { error: 'conflict' });
  assert.deepEqual(await call({ ...create(another), role: 'admin' }), { error: 'invalid' });
  const attempt = randomUUID();
  const claim = { action: 'claim_delivery' as const, id: grant.id, attempt };
  const candidates = [claim, { ...claim, attempt: randomUUID() }];
  const claimed = await Promise.all(candidates.map((candidate) => call(candidate)));
  const elected = claimed.map((value) => AppAccessDeliveryClaimSchema.parse(value).claimed);
  assert.equal(elected.filter(Boolean).length, 1);
  const queued = { action: 'record_delivery' as const, id: grant.id, delivery: 'sent' as const };
  assert.deepEqual(await call({ ...queued, attempt: randomUUID() }), { error: 'conflict' });
  const sender = candidates[elected.indexOf(true)]!.attempt;
  assert.equal(AppAccessInviteResultSchema.parse(await call({ ...queued, attempt: sender })).grant.delivery, 'sent');
  const pending = AppAccessInviteResultSchema.parse(await call(create(unverified))).grant;
  assert.equal(grant.status, 'pending');
  assert.equal(AppAccessGrantPageSchema.parse(await call({ ...list, limit: 1 })).items.length, 1);
  const address = app + '/invite/' + grant.id;
  async function openInvite(page: Page, invitePath: string) {
    await page.goto(app + invitePath);
    const formResponse = page.waitForResponse((response) => response.url() === app + invitePath && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Sign in to accept' }).click();
    assert.equal((await formResponse).status(), 302, 'The same-origin invitation form should open its configured identity provider');
    await page.waitForURL((url) => url.href.startsWith(binding.issuer + '/protocol/openid-connect/auth?'));
  }
  for (const [id, actor] of [[grant.id, another], [pending.id, unverified], [grant.id, member]] as const) {
    const context = await browser.newContext();
    try {
      assert.equal((await context.request.get(app + '/app')).status(), 403);
      const page = await context.newPage();
      const path = '/invite/' + id;
      await page.goto(app + path);
      const invalid = await context.request.post(app + path, { headers: { origin: 'https://outside.example.test' } });
      assert.equal(invalid.status(), 403);
      await openInvite(page, path);
      await enter(page, binding.issuer, actor, (url) => url.origin === app && url.pathname === (actor === member ? path : '/auth/callback'));
      assert.equal((await context.request.get(app + '/api/session')).status(), 401);
      if (actor === member) {
        await page.getByText(requested.address, { exact: true }).waitFor();
        await page.getByText('app-member', { exact: true }).waitFor();
        assert.equal(AppAccessGrantPageSchema.parse(await call(list)).items.find(({ id }) => id === grant.id)?.status, 'pending');
        await Promise.all([page.waitForURL(app + '/app'), page.getByRole('button', { name: 'Accept invitation and open Starter Web' }).click()]);
        await page.getByRole('heading', { name: 'Starter', exact: true }).waitFor();
        await page.getByText('Signed in', { exact: true }).waitFor();
        assert.deepEqual(await (await context.request.get(app + '/api/session')).json(), { signedIn: true, subject: member.subject, role: 'app-member' });
      } else await page.getByText('Use the verified email on the invitation, or ask the app owner for a new invitation.', { exact: true }).waitFor();
    } finally { await context.close(); }
  }
  await restart(sibling);
  assert.deepEqual(await call(list, sibling), { items: [] });
  assert.deepEqual(await call(inspect, sibling), { error: 'not_found' });
  assert.deepEqual(await call({ action: 'revoke_grant', id: grant.id, revision: beforeAcceptance.revision,
    operationId: randomUUID(), approvedUntil: new Date(Date.now() + 20_000).toISOString() }, sibling), { error: 'not_found' });
  assert.equal((await fetch(address, { redirect: 'error' })).status, 200);
  await restart(binding);
  const active = AppAccessGrantPageSchema.parse(await call(list)).items;
  assert.equal(active.find(({ id }) => id === grant.id)?.status, 'active');
  assert.equal(active.find(({ id }) => id === grant.id)?.delivery, 'sent');
  assert.equal(active.find(({ id }) => id === pending.id)?.status, 'pending');
  const returning = await browser.newContext();
  const unaffected = await browser.newContext();
  try {
    const page = await returning.newPage();
    await page.goto(app + '/login');
    await enter(page, binding.issuer, member, (url) => url.href === app + '/app');
    assert.equal((await returning.request.get(app + '/app')).status(), 200);
    assert.equal((await returning.request.get(app + '/api/session')).status(), 200);
    const otherGrant = AppAccessInviteResultSchema.parse(await call(create(another))).grant;
    const otherPage = await unaffected.newPage();
    const otherPath = '/invite/' + otherGrant.id;
    await openInvite(otherPage, otherPath);
    await enter(otherPage, binding.issuer, another, (url) => url.origin === app && url.pathname === otherPath);
    await Promise.all([otherPage.waitForURL(app + '/app'), otherPage.getByRole('button', { name: 'Accept invitation and open Starter Web' }).click()]);
    const accepted = AppAccessGrantObservationSchema.parse(await call(inspect));
    assert.notEqual(accepted.revision, beforeAcceptance.revision);
    const revoke = { action: 'revoke_grant' as const, id: grant.id, operationId: randomUUID(), revision: accepted.revision,
      approvedUntil: new Date(Date.now() + 20_000).toISOString() };
    assert.deepEqual(await call({ ...revoke, revision: beforeAcceptance.revision }), { error: 'conflict' });
    assert.deepEqual(await call({ ...revoke, approvedUntil: new Date(Date.now() - 1000).toISOString() }), { error: 'conflict' });
    assert.equal((await returning.request.get(app + '/app')).status(), 200);
    const revoked = await Promise.all([call(revoke), call(revoke)]);
    assert.deepEqual(revoked[0], revoked[1]);
    const confirmed = AppAccessGrantObservationSchema.parse(await call(inspect));
    assert.equal(confirmed.grant.status, 'revoked');
    assert.equal(confirmed.revocationId, revoke.operationId);
    assert.deepEqual(await call({ ...revoke, operationId: randomUUID() }), { error: 'conflict' });
    assert.equal((await returning.request.get(app + '/app')).status(), 403);
    assert.equal((await returning.request.get(app + '/api/session')).status(), 401);
    assert.equal((await unaffected.request.get(app + '/app')).status(), 200);
    assert.deepEqual(await (await unaffected.request.get(app + '/api/session')).json(), { signedIn: true, subject: another.subject, role: 'app-member' });
  } finally { await Promise.all([returning.close(), unaffected.close()]); }
  await restart(binding);
  assert.equal(AppAccessGrantObservationSchema.parse(await call(inspect)).grant.status, 'revoked');
  const fresh = await browser.newContext();
  try {
    const page = await fresh.newPage();
    await page.goto(app + '/login');
    await enter(page, binding.issuer, member, (url) => url.origin === app && url.pathname === '/auth/callback');
    await page.getByText('This identity has no access to the app.', { exact: true }).waitFor();
    assert.equal((await fresh.request.get(app + '/app')).status(), 403);
  } finally { await fresh.close(); }
  console.log('Starter Web accepted one verified app invitation, denied the wrong and unverified accounts, and preserved the scoped role after restart.');
  console.log('Revoking the selected app grant denied its existing session, preserved another live session, and rejected stale or expired approvals.');
}
