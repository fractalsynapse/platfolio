import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import type { ServiceAddress } from '../../../../packages/contracts/src/service-drafts.ts';
import { servicePublications } from '../../../../packages/deployments/src/service-publications.ts';
import { serviceDrafts } from '../../../../packages/deployments/src/service-drafts.ts';
import { consumerSource, seedConsumerDeployment } from '../../../api/test/fixtures/service-consumer-deployment.ts';
import { fixtureCallback } from '../../../api/test/fixtures/service-binding-provider-acceptance.ts';
import { captureLayout } from './capture-layout.ts';
import { notificationEmail } from './local-mail.ts';

export async function verifySuccessorInBrowser(page: Page, info: TestInfo, store: PostgresStore, provider: ServiceAddress, teamSlug: string) {
  const { installationId, teamId, personId } = provider;
  const origin = new URL(page.url()).origin;
  const publications = servicePublications(store, installationId, origin);
  const drafts = serviceDrafts(store.serviceDrafts);
  async function publish(name: string) {
    const draft = await drafts.save(provider, { name, version: '1.0', capability: 'oidc', audience: 'workspace', availability: 'connect_running' }, randomUUID());
    assert.equal(draft.status, 201);
    const serviceId = draft.body.id;
    const preview = await publications.plan(provider, { serviceId, contractVersion: '1.0' }, randomUUID());
    assert.equal(preview.status, 201);
    const createdAt = new Date().toISOString();
    const approval = await store.approveWorkspaceReview(preview.body.id, personId, preview.body.digest, randomUUID(), createdAt);
    assert.ok(approval?.approvalId);
    const result = await publications.apply(approval.document as Parameters<typeof publications.apply>[0], approval, approval.approvalId);
    assert.equal(result.status, 202);
    assert.equal(result.body.state, 'succeeded');
    return serviceId;
  }
  const activeService = await publish('Shared Identity');
  const nextService = await publish('Shared Identity Next');
  const scope = { installationId, teamId, appId: randomUUID(), environment: 'production' };
  const createdAt = new Date().toISOString();
  const text = 'services:\n  web:\n    image: registry.fixture.test/consumer/starter-web@sha256:' + 'c'.repeat(64) + '\n';
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  const slug = 'starter-web-identity';
  assert.ok(await store.reserveAppDraft({ id: scope.appId, teamId, authorId: personId, slug, displayName: 'Starter Web',
    kind: 'hosted_application', operationId: randomUUID(), requestDigest: digest, inputDigest: digest,
    createdAt, compose: { filename: 'compose.yaml', text, digest, repositorySource: consumerSource } }));
  const env = await store.createAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: digest,
    draft: { teamId, appId: scope.appId, name: scope.environment, revision: randomUUID(),
      mappings: { definitionDigest: digest, connectionId: 'railway', services: [] } } });
  assert.equal(env.status, 'saved');
  const deployment = await seedConsumerDeployment(store, scope, personId);
  const activeId = randomUUID();
  for (const serviceId of [activeService, nextService]) {
    const active = serviceId === activeService;
    const id = active ? activeId : randomUUID();
    const approvalId = randomUUID();
    assert.ok(await store.serviceRequests.reserve({ id, requestId: id, key: id, direction: 'outgoing',
      scope, consumer: scope, serviceId, contractVersion: '1.0', peerId: installationId, appName: 'Starter Web', teamName: 'Workspace',
      startedAt: createdAt, bindingCallback: fixtureCallback,
      decision: { choice: 'approve', messageId: approvalId, at: createdAt, providerApiOrigin: 'https://provider-api.fixture.test' },
    }));
  }
  const dependencies = new URL('/dashboard/teams/' + teamSlug + '/apps/' + slug + '/environments/production/dependencies', origin).href;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(dependencies + '?binding=' + activeId);
  await page.getByRole('button', { name: 'Review and connect', exact: true }).click();
  await expect(page.getByText('Ask the provider owner to verify the application realm before you connect.', { exact: true })).toBeVisible();
  assert.ok(await store.serviceRequests.update({ installationId, id: activeId }, personId, (row) => ({
    ...row, placement: 'placed', consumerWork: { bind: { state: 'succeeded', planId: randomUUID(),
      actorId: personId, approvalId: row.decision!.messageId, startedAt: createdAt } },
  })));
  await page.goto(new URL('configuration', dependencies).href);
  const access = page.getByRole('link', { name: 'App access', exact: true });
  await expect(access).toBeVisible();
  await access.click();
  await expect(page.getByRole('heading', { name: 'App access policy' })).toBeVisible();
  await expect(page.getByText('Closed to enrollment', { exact: true })).toBeVisible();
  await expect(page.getByText('member', { exact: true })).toBeVisible();
  await expect(page.getByText(fixtureCallback, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Invite|Enable registration/ })).toHaveCount(0);
  await captureLayout(page, info, 'app-access-policy');
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'invite-only');
  await page.reload();
  await page.getByRole('link', { name: 'Invite app user', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Invite app user', exact: true })).toBeVisible();
  const email = 'starter-invite@fixture.test';
  await page.getByLabel('Email address (required)').fill(email);
  await expect(page.getByLabel('App role (required)')).toHaveValue('member');
  await captureLayout(page, info, 'app-user-invitation-form');
  await page.getByLabel('Email address (required)').fill(email);
  await page.getByRole('button', { name: 'Send invitation', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Invitation created' })).toContainText('Sent to mail relay');
  await expect(page.getByRole('listitem').filter({ hasText: email })).toContainText('Pending acceptance');
  const notice = await notificationEmail(email, 'You’re invited to Starter Web');
  assert.match(notice, new RegExp(new URL('/invite/', fixtureCallback).href.replaceAll('.', '\\.') + '[a-f0-9-]{36}'));
  await captureLayout(page, info, 'app-user-invitation-sent');
  const grantRow = page.getByRole('listitem').filter({ hasText: email });
  const remove = grantRow.getByRole('button', { name: 'Review removal', exact: true });
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Review removal of app access', exact: true })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await expect(grantRow).toContainText('Pending acceptance');
  await remove.click();
  await captureLayout(page, info, 'app-access-revocation-review');
  await page.getByRole('button', { name: 'Remove app access', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'App access revocation verified', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'The app confirmed removal' })).toBeVisible();
  await captureLayout(page, info, 'app-access-revocation-verified');
  await page.getByRole('link', { name: 'Back to app access', exact: true }).click();
  await expect(grantRow).toContainText('Revoked');
  await expect(remove).toHaveCount(0);
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'registration-unavailable');
  await page.getByRole('button', { name: 'Review public registration', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review public app registration', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Verify that this app and its bound issuer' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enable public registration', exact: true })).toHaveCount(0);
  await captureLayout(page, info, 'app-enrollment-unsupported');
  await page.getByRole('link', { name: 'Back to app access', exact: true }).click();
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'invite-only');
  await page.getByRole('button', { name: 'Review public registration', exact: true }).click();
  await expect(page.getByText('app-fixture-client', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'app-enrollment-review');
  await page.getByRole('button', { name: 'Enable public registration', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Public registration verified', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /View registration/ })).toHaveAttribute('href', new URL('/register', fixtureCallback).href);
  await captureLayout(page, info, 'app-enrollment-verified');
  await page.getByRole('link', { name: 'Back to app access', exact: true }).click();
  await expect(page.getByText('Public registration', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Public registration is enabled' })).toBeVisible();
  await captureLayout(page, info, 'app-enrollment-public-policy');
  await page.getByRole('button', { name: 'Review invite-only access', exact: true }).click();
  await page.getByRole('button', { name: 'Apply enrollment policy', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'App enrollment verified', exact: true })).toBeVisible();
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'pending');
  await page.goto(dependencies);
  const connected = page.getByRole('listitem').filter({ has: page.getByText('Shared Identity', { exact: true }) });
  await expect(connected.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Shared Identity Next' }).getByText('Access approved', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'consumer-dependencies-bindings');
  await connected.getByRole('link', { name: 'Manage connection', exact: true }).press('Enter');
  await expect(page).toHaveURL(dependencies + '?binding=' + activeId);
  async function reviewSuccessor() {
    await page.getByRole('link', { name: 'Replace identity service', exact: true }).click();
    await page.getByLabel('Approved service (required)', { exact: true }).selectOption(nextService);
    await page.getByRole('button', { name: 'Review identity replacement', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review identity replacement', exact: true })).toBeVisible();
  }
  async function switchSignIn() {
    await page.getByRole('button', { name: 'Review identity switch', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review identity switch', exact: true })).toBeVisible();
    await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'pending');
    await page.getByRole('button', { name: 'Switch sign-in', exact: true }).click();
    await expect(page.getByRole('link', { name: /Test active sign-in/ })).toHaveAttribute('href', new URL('/auth/verify-successor', fixtureCallback).href, { timeout: 20_000 });
  }
  await reviewSuccessor();
  await expect(page.getByText('Shared Identity Next · 1.0', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'shared-identity-successor-review');
  await page.getByRole('button', { name: 'Verify successor connection', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Verify the successor', exact: true })).toBeVisible();
  const testSignIn = page.getByRole('link', { name: /Test Starter Web sign-in/ });
  await expect(testSignIn).toHaveAttribute('href', new URL('/auth/verify-successor', fixtureCallback).href, { timeout: 20_000 });
  await captureLayout(page, info, 'shared-identity-successor-pending');
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'role_mismatch');
  await expect(page.getByRole('status').filter({ hasText: 'Grant the expected app role on the successor, then test sign-in again.' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: /Retry successor verification/ })).toHaveAttribute('href', new URL('/auth/verify-successor', fixtureCallback).href);
  await captureLayout(page, info, 'shared-identity-successor-role-mismatch', { widths: [360] });
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'verified');
  await expect(page.getByText('Successor sign-in verified', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Back to Dependencies', exact: true }).click();
  await expect(page.getByText('Identity connection verified', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View successor verification', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'View successor verification', exact: true }).click();
  await switchSignIn();
  assert.equal((await store.serviceRequests.get({ installationId, id: activeId }))?.placement, 'placed');
  await captureLayout(page, info, 'shared-identity-cutover-pending');
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'role_mismatch');
  await expect(page.getByText('The successor sign-in returned without the expected role', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Restore previous sign-in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Previous sign-in restored', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Restore previous sign-in', exact: true })).toHaveCount(0);
  await captureLayout(page, info, 'shared-identity-cutover-restored');
  await page.getByRole('link', { name: 'Back to active binding', exact: true }).click();
  await expect(page.getByText('Identity connection verified', { exact: true })).toBeVisible();
  assert.equal((await store.latestAppDeployment(scope))?.id, deployment.id);
  assert.equal((await store.serviceRequests.get({ installationId, id: activeId }))?.placement, 'placed');
  await reviewSuccessor();
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'verified');
  await page.getByRole('button', { name: 'Verify successor connection', exact: true }).click();
  await expect(page.getByText('Successor sign-in verified', { exact: true })).toBeVisible({ timeout: 20_000 });
  await switchSignIn();
  await writeFile(process.env.PLAYWRIGHT_SUCCESSOR_PROOF!, 'verified');
  await expect(page.getByRole('heading', { name: 'Identity switch verified', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Previous client revoked', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Dependencies', exact: true }).click();
  await expect(page.getByText('Identity connection verified', { exact: true })).toBeVisible();
  await expect(page.getByText('Shared Identity Next', { exact: true })).toBeVisible();
  assert.equal((await store.latestAppDeployment(scope))?.id, deployment.id);
  assert.equal((await store.serviceRequests.get({ installationId, id: activeId }))?.placement, 'revoked');
}
