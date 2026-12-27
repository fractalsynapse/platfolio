import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { components } from '@platfolio/api-contract/product-types';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { SHARED_IDENTITY_RELEASE } from '../../../../packages/manifest/src/template-catalog.ts';
import { sharedIdentityOrigin } from '../../../api/test/fixtures/shared-identity-realm.ts';
import { captureLayout } from './capture-layout.ts';
import { verifyServiceRetirement } from './service-retirement.ts';
import { verifySuccessorInBrowser } from './service-successor.ts';

export async function verifyIdentityProviderSetup(page: Page, info: TestInfo) {
  const from = page.url();
  const fixture = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE!) as { database: string; installationId: string; teamId: string };
  const store = new PostgresStore({ connectionString: fixture.database });
  try {
    const team = await store.getTeam(fixture.teamId);
    const actorId = (await store.listTeamMembers(fixture.teamId)).find(({ role }) => role === 'owner')?.personId;
    assert.ok(team.ok && actorId);
    const scope = { teamId: fixture.teamId, appId: randomUUID(), environment: 'production', installationId: fixture.installationId };
    const createdAt = new Date().toISOString();
    const image = SHARED_IDENTITY_RELEASE.image;
    const imageDigest = image.split('@')[1]!;
    const text = `services:\n  keycloak:\n    image: ${image}\n    expose: [8080]\n`;
    const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
    assert.ok(await store.reserveAppDraft({ id: scope.appId, teamId: scope.teamId, authorId: actorId, slug: 'shared-identity',
      displayName: 'Shared Identity', kind: 'shared_service', operationId: randomUUID(), requestDigest: digest, inputDigest: digest,
      createdAt, compose: { filename: 'compose.yaml', text, digest } }));
    const mappingRevision = randomUUID();
    const env = await store.createAppEnvironment({ actorId, key: randomUUID(), requestHash: digest,
      draft: { teamId: scope.teamId, appId: scope.appId, name: scope.environment, revision: mappingRevision,
        mappings: { definitionDigest: digest, connectionId: 'railway', services: [] } } });
    assert.equal(env.status, 'saved');
    const path = '/dashboard/teams/' + team.value.name + '/apps/shared-identity/environments/production/dependencies';
    const dependencies = new URL(path, from).href;
    await page.goto(dependencies);
    await expect(page.getByRole('heading', { name: 'Provided services', exact: true })).toBeVisible();
    await expect(page.getByText('No contract saved', { exact: true })).toBeVisible();
    await captureLayout(page, info, 'provided-services-empty');
    await page.getByRole('link', { name: 'Set up Shared Identity', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Deploy Shared Identity first');
    await expect(page.getByRole('button', { name: 'Verify and save', exact: true })).toHaveCount(0);
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const plan: components['schemas']['Plan'] = { id, scope, action: 'deploy', digest, expiresAt, approval: 'human', blockers: [], changes: [],
      proposed: { kind: 'release', digest, releaseId: 'shared-identity-0-1-1', recipeDigest: digest } };
    const providerPlan = { teamId: scope.teamId, instanceId: scope.appId, provider: 'railway', environments: [{ name: scope.environment,
      services: [{ name: 'keycloak', digest: imageDigest }], domains: [{ service: 'keycloak' }] }] };
    assert.ok(await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId, requestKey: randomUUID(), intentDigest: digest,
      expiresAt, digest, document: { kind: 'deployment', mappingRevision, providerPlan, plan } }));
    const approvalId = randomUUID();
    assert.ok(await store.approveWorkspaceReview(id, actorId, digest, approvalId, new Date().toISOString()));
    const work = await store.reserveAppDeployment({ ...scope, id, actorId, approvalId, mappingRevision, createdAt, action: 'deploy' });
    assert.ok(work);
    assert.ok(await store.writeAppDeployment({ ...work, revision: 1, attempts: 1, state: 'succeeded', projectId: 'fixture-shared-identity',
      providerHostname: new URL(sharedIdentityOrigin).hostname, observed: [{ service: 'keycloak', digest: imageDigest, deploymentId: 'fixture-keycloak' }] }));
    await page.reload();
    await expect(page.getByRole('status')).toContainText('Connect the application realm');
    const realm = page.getByRole('textbox', { name: 'Application realm (required)', exact: true });
    await expect(realm).toHaveAttribute('required', '');
    await captureLayout(page, info, 'shared-identity-provider-setup', { prepare: async () => {
      await expect(realm).toHaveCSS('min-height', '44px');
      await expect(realm.locator('xpath=ancestor::form')).toHaveCSS('display', 'grid');
    } });
    const account = JSON.parse(process.env.PLAYWRIGHT_SHARED_IDENTITY_ACCOUNT!) as { realm: string; clientId: string; clientSecret: string };
    async function submit(selectedRealm: string, secret: string) {
      if (await realm.isEditable()) await realm.fill(selectedRealm);
      else await expect(realm).toHaveValue(selectedRealm);
      await page.getByLabel('Service account client ID').fill(account.clientId);
      await page.getByLabel('Client secret').fill(secret);
      const request = page.waitForRequest((entry) => entry.method() === 'POST' && entry.url().startsWith(dependencies));
      await page.getByRole('button', { name: 'Verify and save', exact: true }).click();
      const submitted = (await request).postData()!;
      assert.ok(submitted.includes('encryptedHandoff=v1.'));
      assert.ok(!submitted.includes(secret) && !submitted.includes(account.clientId));
    }
    const invalidRealm = 'Check the application realm, its mail settings, and the credential authorized for this deployment.';
    await submit('master', account.clientSecret);
    await expect(page.getByRole('alert')).toHaveText(invalidRealm);
    await expect(page.getByRole('status')).toContainText('Connect the application realm');
    await submit(account.realm, account.clientSecret);
    await expect(page.getByRole('status')).toContainText('Shared Identity verified and saved');
    await expect(page.getByText(sharedIdentityOrigin + '/realms/' + account.realm, { exact: true })).toBeVisible();
    assert.ok(!(await page.content()).includes(account.clientSecret));
    await captureLayout(page, info, 'shared-identity-provider-verified');
    await page.getByRole('link', { name: 'Update service account', exact: true }).click();
    await submit(account.realm, 'invalid-local-fixture-client-secret');
    await expect(page.getByRole('alert')).toHaveText(invalidRealm);
    await expect(page.getByRole('status')).toContainText('Shared Identity is ready');
    await page.getByRole('link', { name: 'Back to provided services', exact: true }).click();
    await expect(page).toHaveURL(dependencies);
    await verifyServiceRetirement(page, info, store, scope, id);
    await verifySuccessorInBrowser(page, info, store, { ...scope, personId: actorId }, team.value.name);
  } finally {
    await store.close();
  }
  await page.goto(from);
}
