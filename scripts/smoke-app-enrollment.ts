import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Browser, type Page } from '@playwright/test';
import { AppAccessEnrollmentObservationSchema, AppAccessGrantPageSchema, AppAccessInviteResultSchema } from '../packages/contracts/src/app-access-authority.ts';
import { successorIdentityInputs } from '../packages/contracts/src/service-binding-peer.ts';
import { buildPlan, marketplaceBundleManifest } from '../packages/manifest/src/index.ts';
import { appAccessRequest, type FixtureAppBinding } from './smoke-app-invitations.ts';

export function verifyEnrollmentRecipe(source: string, digest: string) {
  const read = (name: string) => readFileSync(join(source, name), 'utf8');
  const image = 'registry.fixture.test/platfolio-starter-web:enrollment-rehearsal@' + digest;
  const { manifest, inventory } = marketplaceBundleManifest({ compose: read('compose.yaml'), inventory: read('environment.yaml'), offer: 'free',
    deployment: { configuration: read('platfolio.marketplace.yaml'), services: { web: image } } }, [image], 'hosted-application');
  const plan = buildPlan(manifest, { instanceId: randomUUID(), teamId: 'fixture-team', environment: 'staging', inventory });
  const web = plan.environments[0]?.services.find(({ name }) => name === 'web');
  assert.equal(web?.digest, digest);
  assert.deepEqual(web?.env.find(({ name }) => name === 'OIDC_APP_INVITE_ROLE'), { name: 'OIDC_APP_INVITE_ROLE', literal: '' });
  for (const name of ['OIDC_APP_ACCOUNTS', ...successorIdentityInputs]) {
    const entry = inventory.find((item) => item.name === name);
    assert.ok(entry?.kind === 'secret' && entry.service === 'web' && !entry.required);
    assert.deepEqual(web?.secrets.find((secret) => secret.name === name), { name, source: 'preserve' });
  }
}

async function openIdentityEmail(page: Page, mailbox: string, issuer: string, email: string, subject: RegExp) {
  let link: string | undefined;
  await expect.poll(async () => {
    const inbox = await fetch(mailbox + '/api/v1/search?' + new URLSearchParams({ query: 'to:' + email }), { signal: AbortSignal.timeout(3000) });
    const { messages } = await inbox.json() as { messages?: { ID: string; Subject: string }[] };
    const id = messages?.find(({ Subject }) => subject.test(Subject))?.ID;
    if (!id) return false;
    const message = await fetch(mailbox + '/api/v1/message/' + id, { signal: AbortSignal.timeout(3000) });
    const { Text } = await message.json() as { Text: string };
    link = Text.match(/https?:\/\/[^\s<>]+\/login-actions\/action-token\?[^\s<>]+/)?.[0];
    return Boolean(link?.startsWith(issuer + '/login-actions/action-token?'));
  }, { timeout: 20_000, message: 'Expected account mail for this app issuer' }).toBe(true);
  await page.goto(link!);
}

export async function verifyFirstTimeAppEnrollment(input: { app: string; binding: FixtureAppBinding; unsupported: FixtureAppBinding;
  browser: Browser; mailbox: string; restart: (binding: FixtureAppBinding) => Promise<void> }) {
  const { app, binding, unsupported, browser, mailbox, restart } = input;
  const call = appAccessRequest(app, binding);
  const policy = () => call({ action: 'inspect_enrollment' }).then((result) => AppAccessEnrollmentObservationSchema.parse(result));
  const grants = () => call({ action: 'list', limit: 25 }).then((result) => AppAccessGrantPageSchema.parse(result).items);
  const change = (revision: string, mode: 'public' | 'invite_only' | 'closed') => ({ action: 'change_enrollment' as const, revision, mode,
    ...(mode === 'public' ? { defaultRole: 'app-member' } : {}), operationId: randomUUID(), approvedUntil: new Date(Date.now() + 45_000).toISOString() });
  assert.equal((await policy()).policy.mode, 'invite_only');
  assert.equal((await fetch(app + '/register')).status, 404);
  const invited = 'first-time-invite@example.test';
  const { grant } = AppAccessInviteResultSchema.parse(await call({ action: 'invite', role: 'app-member', address: invited, idempotencyKey: randomUUID() }));
  async function createAccount(entry: string, button: string, email: string, after: string) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(app + entry);
      await page.getByRole('button', { name: button, exact: true }).click();
      await page.locator('#email').waitFor();
      assert.ok(page.url().startsWith(binding.issuer + '/'));
      await page.locator('#firstName').fill('App');
      await page.locator('#lastName').fill('Member');
      await page.locator('#email').fill(email);
      await page.locator('#username').fill(email);
      const password = randomBytes(24).toString('base64url') + 'Aa1!';
      // The realm may ask for a password on the form or after email verification.
      if (await page.locator('#password').count()) {
        await page.locator('#password').fill(password);
        await page.locator('#password-confirm').fill(password);
      }
      await page.locator('#kc-register-form [type=submit]').click();
      assert.equal((await context.request.get(app + '/api/session')).status(), 401);
      assert.equal((await grants()).filter(({ address, status }) => address === email && status === 'active').length, 0);
      await openIdentityEmail(page, mailbox, binding.issuer, email, /verify email/i);
      const confirm = page.getByRole('link', { name: /click here to proceed|verify email address/i });
      if (await confirm.count()) await confirm.click();
      if (await page.locator('#password-new').count()) {
        await page.locator('#password-new').fill(password);
        await page.locator('#password-confirm').fill(password);
        await page.locator('#kc-passwd-update-form [type=submit]').click();
      }
      await page.waitForURL(app + after, { timeout: 20_000 });
      if (entry.startsWith('/invite/')) {
        await page.getByText(email, { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Accept invitation and open Starter Web', exact: true }).click();
        await page.waitForURL(app + '/app');
      }
      const result = await context.request.get(app + '/api/session');
      assert.equal(result.status(), 200);
      assert.equal((await result.json() as { role?: string }).role, 'app-member');
    } finally { await context.close(); }
  }
  await createAccount('/invite/' + grant.id, 'Create invited account', invited, '/invite/' + grant.id);
  assert.equal((await grants()).find(({ id }) => id === grant.id)?.status, 'active');
  const password = randomBytes(24).toString('base64url') + 'Aa1!';
  const recovery = await browser.newContext();
  try {
    const page = await recovery.newPage();
    await page.goto(app + '/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await page.locator('body.platfolio-auth #kc-reset-password-form').waitFor();
    await page.locator('#username').fill(invited);
    await page.locator('#kc-reset-password-form [type=submit]').click();
    await openIdentityEmail(page, mailbox, binding.issuer, invited, /reset password/i);
    const confirm = page.getByRole('link', { name: /click here to proceed/i });
    if (await confirm.count()) await confirm.click();
    await page.locator('body.platfolio-auth #kc-passwd-update-form').waitFor();
    await page.locator('#password-new').fill(password);
    await page.locator('#password-confirm').fill(password);
    await page.locator('#kc-passwd-update-form [type=submit]').click();
  } finally { await recovery.close(); }
  const returning = await browser.newContext();
  try {
    const page = await returning.newPage();
    await page.goto(app + '/login');
    await page.locator('#username').fill(invited);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
    await page.waitForURL(app + '/app');
    assert.equal((await (await returning.request.get(app + '/api/session')).json()).role, 'app-member');
  } finally { await returning.close(); }
  console.log('The branded recovery flow updated the password and retained the invited app role.');
  assert.equal((await policy()).policy.mode, 'invite_only');
  const enable = change((await policy()).revision, 'public');
  assert.deepEqual(await call({ ...enable, defaultRole: 'owner' }), { error: 'invalid' });
  assert.deepEqual(await call({ ...enable, approvedUntil: new Date(Date.now() - 1000).toISOString() }), { error: 'conflict' });
  const enabled = AppAccessEnrollmentObservationSchema.parse(await call(enable));
  assert.equal(enabled.operationId, enable.operationId);
  assert.equal(enabled.policy.mode, 'public');
  assert.deepEqual(await call(enable), enabled);
  await createAccount('/register', 'Create account', 'first-public@example.test', '/app');
  assert.ok((await grants()).some(({ address, role, status }) => address === 'first-public@example.test' && role === 'app-member' && status === 'active'));
  const close = change(enabled.revision, 'closed');
  assert.equal(AppAccessEnrollmentObservationSchema.parse(await call(close)).policy.mode, 'closed');
  assert.equal((await fetch(app + '/register')).status, 404);
  await restart(unsupported);
  const unsupportedPolicy = AppAccessEnrollmentObservationSchema.parse(await call({ action: 'inspect_enrollment' }, unsupported));
  assert.deepEqual(await call(change(unsupportedPolicy.revision, 'public'), unsupported), { error: 'unsupported' });
  await restart(binding);
  assert.equal((await policy()).policy.mode, 'closed');
  assert.equal((await grants()).filter(({ status }) => status === 'active').length, 2);
  console.log('First-time invite and public registrations verified mail with Keycloak and received only the configured app role. Closing enrollment and an unsupported issuer denied new public registration.');
}
