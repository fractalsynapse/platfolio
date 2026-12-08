import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import { AppAccessDeliveryClaimSchema, AppAccessGrantPageSchema, AppAccessInviteResultSchema, appAccessAuthorityPath, appAccessAuthoritySignature,
  appAccessProofHeader, verifyAppAccessAuthoritySignature, type AppAccessAuthorityBinding, type AppAccessGrantIntent } from '../packages/contracts/src/app-access-authority.ts';

export const unverifiedInviteeName = 'starter-unverified';
type Binding = AppAccessAuthorityBinding & { secret: string };
type Person = { name: string; password: string; subject: string };

export async function verifyAppInvitations(input: { app: string; binding: Binding; browser: Browser; member: Person; another: Person;
  unverified: Person; sibling: Binding; enter: (page: Page, issuer: string, person: Person, match: (url: URL) => boolean) => Promise<void>;
  restart: (binding: Binding) => Promise<void> }) {
  const { app, binding, browser, enter, member, another, unverified, sibling, restart } = input;
  async function call(intent: AppAccessGrantIntent, select = binding, auth = select) {
    const attempt = { ...intent, nonce: randomBytes(32).toString('base64url'), expiresAt: new Date(Date.now() + 30_000).toISOString() };
    const body = JSON.stringify(attempt);
    const response = await fetch(app + appAccessAuthorityPath, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', [appAccessProofHeader]: appAccessAuthoritySignature(auth.secret, auth, attempt, 'request', body) } });
    if (response.status === 404) return { error: 'not_found' };
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.ok(verifyAppAccessAuthoritySignature(select.secret, select, attempt, 'response', text, response.headers.get(appAccessProofHeader)));
    return JSON.parse(text) as unknown;
  }
  const create = (person: Person) => ({ action: 'invite' as const, address: person.name + '@example.test', role: 'app-member', idempotencyKey: randomUUID() });
  const requested = create(member);
  const list = { action: 'list' as const, limit: 25 };
  assert.deepEqual(await call(list, binding, sibling), { error: 'not_found' });
  assert.deepEqual(await call(requested), await call(requested));
  const retries = await Promise.all(Array.from({ length: 4 }, () => call(requested)));
  const { grant } = AppAccessInviteResultSchema.parse(retries[0]);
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
  for (const [id, actor] of [[grant.id, another], [pending.id, unverified], [grant.id, member]] as const) {
    const context = await browser.newContext();
    try {
      assert.equal((await context.request.get(app + '/app')).status(), 403);
      const page = await context.newPage();
      const path = '/invite/' + id;
      await page.goto(app + path);
      const invalid = await context.request.post(app + path, { headers: { origin: 'https://outside.example.test' } });
      assert.equal(invalid.status(), 403);
      const formResponse = page.waitForResponse((response) => response.url() === app + path && response.request().method() === 'POST');
      await page.getByRole('button', { name: 'Sign in to accept' }).click();
      assert.equal((await formResponse).status(), 302, 'The same-origin invitation form should open its configured identity provider');
      await page.waitForURL((url) => url.href.startsWith(binding.issuer + '/protocol/openid-connect/auth?'));
      await enter(page, binding.issuer, actor, (url) => url.origin === app && url.pathname === (actor === member ? path : '/auth/callback'));
      assert.equal((await context.request.get(app + '/api/session')).status(), 401);
      if (actor === member) {
        await page.getByText(requested.address, { exact: true }).waitFor();
        await page.getByText('app-member', { exact: true }).waitFor();
        assert.equal(AppAccessGrantPageSchema.parse(await call(list)).items.find(({ id }) => id === grant.id)?.status, 'pending');
        await Promise.all([page.waitForURL(app + '/app'), page.getByRole('button', { name: 'Accept invitation and open Starter Web' }).click()]);
        assert.deepEqual(await (await context.request.get(app + '/api/session')).json(), { signedIn: true, subject: member.subject, role: 'app-member' });
      } else await page.getByText('Use the verified email on the invitation, or ask the app owner for a new invitation.', { exact: true }).waitFor();
    } finally { await context.close(); }
  }
  await restart(sibling);
  assert.deepEqual(await call(list, sibling), { items: [] });
  assert.equal((await fetch(address, { redirect: 'error' })).status, 200);
  await restart(binding);
  const active = AppAccessGrantPageSchema.parse(await call(list)).items;
  assert.equal(active.find(({ id }) => id === grant.id)?.status, 'active');
  assert.equal(active.find(({ id }) => id === grant.id)?.delivery, 'sent');
  assert.equal(active.find(({ id }) => id === pending.id)?.status, 'pending');
  const returning = await browser.newContext();
  try {
    const page = await returning.newPage();
    await page.goto(app + '/login');
    await enter(page, binding.issuer, member, (url) => url.href === app + '/app');
    assert.equal((await returning.request.get(app + '/app')).status(), 200);
    assert.equal((await returning.request.get(app + '/api/session')).status(), 200);
  } finally { await returning.close(); }
  console.log('Starter Web accepted one verified app invitation, denied the wrong and unverified accounts, and preserved the scoped role after restart.');
}
