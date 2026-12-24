import { expect, type Page, type TestInfo } from '@playwright/test';
import type { components } from '@platfolio/api-contract/product-types';
import { githubFixtureTag, githubFixtureNextTag, githubFixtureRepo, githubFixtureUpdateTag } from '../../../control-plane/test/fixtures-github-connection.ts';
import { verifyProductionPromotion } from './acquired-staging.ts';
import { verifyColdRedeployFromEvidence } from './cold-redeploy.ts';
import { verifySavedDisk } from './saved-disk.ts';
import { verifyAppCheckpoint } from './app-checkpoint.ts';
import { captureLayout } from './capture-layout.ts';
import { openSection } from './section-link.ts';
import { expectServiceImageDigest, openDeploymentOptions } from './deployment-evidence.ts';
import { verifyRetainedCopy } from './private-registry.ts';
import { verifyPublisherDecisions } from './publisher-decisions.ts';

const imageHeaders = { Accept: 'application/vnd.oci.image.manifest.v1+json' };

export async function verifySourceDeploymentAndPromotion(page: Page, draft: string, info: TestInfo) {
  const production = await buildAndDeploy(page, draft, 'production', info);
  const published = await verifyRetainedPublicationDelivery(page, info, production);
  await page.getByText('Show exact pins').click();
  await verifyColdRedeployFromEvidence(page);
  const oldEvidence = page.url();
  const original = (await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent())!;
  const initialStage = await buildAndDeploy(page, draft, 'staging', info);
  const firstStageEvidence = page.url();
  const stage = await buildAndDeploy(page, draft, 'update', info);
  expect(stage).not.toBe(initialStage);
  expect(stage).not.toBe(production);
  await verifyProductionPromotion(page, original);
  await expectServiceImageDigest(page, stage);
  await verifyColdRedeployFromEvidence(page);
  await expectServiceImageDigest(page, stage);
  await verifyAppCheckpoint(page, info);
  await page.goto(firstStageEvidence);
  await expectServiceImageDigest(page, initialStage);
  await page.goto(oldEvidence);
  await expectServiceImageDigest(page, production);
  await expect(page.getByRole('link', { name: 'View acquisition', exact: true })).toHaveCount(0);
  const privateRegistry = process.env.PLAYWRIGHT_RETAINED_REGISTRY_BACKEND!;
  const buildRepository = (await registryRepositories(page, privateRegistry))
    .find((repository) => repository.endsWith('/projects/compose-from-github/web'));
  expect(buildRepository).toBeTruthy();
  const privateImage = await page.request.head(new URL('/v2/' + buildRepository + '/manifests/' + stage, privateRegistry).href,
    { headers: imageHeaders });
  expect(privateImage.status()).toBe(200);
  expect(privateImage.headers()['docker-content-digest']).toBe(stage);
  await expectOnlyReviewedRelease(page, published, production);
  await verifySavedDisk(page);
  await verifyRetiredRelease(page, info, published, production);
}

async function registryRepositories(page: Page, backend: string) {
  const response = await page.request.get(new URL('/v2/_catalog', backend).href);
  expect(response.ok()).toBe(true);
  const { repositories } = await response.json() as { repositories: string[] };
  return repositories.sort();
}

async function expectOnlyReviewedRelease(page: Page, published: { listingId: string; repositories: string[]; image: string }, digest: string) {
  const releases = await page.request.get(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/api/v2/platforms/' +
    encodeURIComponent(published.listingId) + '/releases');
  expect(releases.ok()).toBe(true);
  const { items } = await releases.json() as components['schemas']['ReleasePage'];
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ version: githubFixtureTag, status: 'published',
    pin: { kind: 'release', images: [{ service: 'web', digest }] } });
  expect(await registryRepositories(page, process.env.PLAYWRIGHT_HUB_REGISTRY_BACKEND!)).toEqual(published.repositories);
  const hubImage = await page.request.head(published.image, { headers: imageHeaders });
  expect(hubImage.status()).toBe(200);
  expect(hubImage.headers()['docker-content-digest']).toBe(digest);
}

async function verifyRetiredRelease(page: Page, info: TestInfo, published: { listingId: string; marketplace: string; receipt: string; publisher: string },
  digest: string) {
  const deployment = page.url();
  await verifyPublisherDecisions(page, info, published);
  await page.goto(published.marketplace);
  await expect(page.getByRole('link', { name: 'Compose from GitHub', exact: true })).toHaveCount(0);

  const listing = new URL(published.marketplace);
  listing.searchParams.set('listing', published.listingId);
  await page.goto(listing.href);
  await expect(page.getByRole('link', { name: 'Select release ' + githubFixtureTag })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'This platform has been retired' })).toBeVisible();
  await captureLayout(page, info, 'spoke-retired-listing');
  await page.getByRole('link', { name: githubFixtureTag, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'This platform has been retired' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Select release ' + githubFixtureTag })).toHaveCount(0);
  await page.getByRole('link', { name: 'Acquisitions', exact: true }).click();
  const receipt = new URL(published.receipt);
  await page.getByRole('link').and(page.locator(`a[href=${JSON.stringify(receipt.pathname)}]`)).click();
  await expect(page).toHaveURL(receipt.href);
  await expect(page.getByText('Available offline', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Configure deployment', exact: true })).toBeVisible();
  await page.getByText('Show retained image references', { exact: true }).click();
  await expect(page.getByRole('list', { name: 'Retained image references' })).toContainText(digest);
  await page.goto(deployment);
}

async function verifyRetainedPublicationDelivery(page: Page, info: TestInfo, digest: string) {
  const deployment = page.url();
  await openDeploymentOptions(page);
  await page.getByRole('link', { name: 'Create release', exact: true }).click();
  await page.getByLabel('Summary').fill('A release from the verified Starter Web build.');
  await page.getByRole('button', { name: 'Save listing', exact: true }).click();
  const delivery = page.getByLabel('Image delivery');
  await delivery.selectOption('mixed');
  await delivery.selectOption('hub_registry');
  const releaseNotes = 'Verified Starter Web image for the first retained release.';
  await page.getByLabel('Release notes').fill(releaseNotes);
  await page.getByRole('button', { name: 'Review exact release' }).click();
  await expect(page.getByRole('heading', { name: 'Review publication', exact: true })).toBeVisible();
  const bundle = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Release package', exact: true }) });
  await expect(page.getByText(releaseNotes, { exact: true })).toBeVisible();
  await expect(bundle.getByText('Verified image · Platfolio registry')).toBeVisible();
  await expect(bundle.locator('pre')).toContainText(new RegExp('/approved/[a-f0-9]{64}/web@' + digest));
  await expect(page.getByText('Public after hub verification')).toBeVisible();
  await captureLayout(page, info, 'publisher-retained-release-review');
  const reference = await bundle.locator('.review-image code').textContent();
  const [repository, reviewedDigest] = new URL('http://' + reference).pathname.split('@');
  expect(reviewedDigest).toBe(digest);
  const reviewedRecipe = await bundle.locator('p').filter({ hasText: /^Recipe sha256:/ }).locator('code').textContent();
  expect(reviewedRecipe).toMatch(/^sha256:[a-f0-9]{64}$/);
  const manifest = (backend: string, repo: string) => new URL(`/v2${repo}/manifests/${digest}`, backend).href;
  const hubImage = manifest(process.env.PLAYWRIGHT_HUB_REGISTRY_BACKEND!, repository!);
  expect((await page.request.head(hubImage, { headers: imageHeaders })).status()).toBe(404);
  const hubCatalog = () => page.request.get(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/api/v2/platforms', {
    params: { q: 'Compose from GitHub' },
  });
  const priorCatalog = await hubCatalog();
  expect(priorCatalog.ok()).toBe(true);
  expect((await priorCatalog.json()).items).toEqual([]);
  const teamPath = new URL(deployment).pathname.split('/apps/')[0]!;
  const catalog = new URL(teamPath + '/marketplace', deployment);

  await page.getByRole('button', { name: 'Approve and publish' }).click();
  await expect(page).toHaveURL(/\/publishing\/listing-/, { timeout: 45_000 });
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  const published = await page.request.head(hubImage, { headers: imageHeaders });
  expect(published.status()).toBe(200);
  expect(published.headers()['docker-content-digest']).toBe(digest);
  const currentCatalog = await hubCatalog();
  expect(currentCatalog.ok()).toBe(true);
  const { items } = await currentCatalog.json() as components['schemas']['ListingPage'];
  expect(items).toHaveLength(1);
  const listingId = items[0]!.id;
  const publicReleases = await page.request.get(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/api/v2/platforms/' +
    encodeURIComponent(listingId) + '/releases');
  expect(publicReleases.ok()).toBe(true);
  const publicRelease = (await publicReleases.json() as components['schemas']['ReleasePage']).items[0]!;
  expect(publicRelease.changes).toBe(releaseNotes);
  expect(publicRelease.pin.recipeDigest).toBe(reviewedRecipe);
  await page.getByRole('link', { name: 'View delivery record', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Release delivery record', exact: true })).toBeVisible();
  const deliveryRecord = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Published delivery', exact: true }) });
  await expect(deliveryRecord.getByText('Platfolio registry', { exact: true })).toBeVisible();
  for (const value of [publicRelease.pin.digest, reviewedRecipe!, reference!.split('@')[0]!, digest, releaseNotes]) {
    await expect(deliveryRecord.getByText(value, { exact: true })).toBeVisible();
  }
  await expect(deliveryRecord.locator('time')).toHaveAttribute('datetime', publicRelease.publishedAt!);
  await captureLayout(page, info, 'publisher-delivery-record');
  await page.getByRole('link', { name: 'Back to releases', exact: true }).click();
  await expect(page.getByRole('link', { name: 'View delivery record', exact: true })).toBeVisible();
  const publisher = page.url();
  const repositories = await registryRepositories(page, process.env.PLAYWRIGHT_HUB_REGISTRY_BACKEND!);

  await page.goto(catalog.href);
  await page.getByRole('link', { name: 'Compose from GitHub', exact: true }).click();
  await page.getByRole('link', { name: 'Select release ' + githubFixtureTag, exact: true }).click();
  await page.getByRole('button', { name: 'Acquire release', exact: true }).click();
  await expect(page).toHaveURL((url) => url.origin === catalog.origin && url.pathname.startsWith(teamPath + '/marketplace/acquisitions/'));
  const sources = page.getByRole('list', { name: 'Upstream image repositories', exact: true });
  const source = reference!.split('@')[0]!;
  await expect(sources.getByText(source, { exact: true })).toBeVisible();
  await page.getByText('Show recipe digest', { exact: true }).click();
  await expect(page.getByText(reviewedRecipe!, { exact: true })).toBeVisible();
  await verifyRetainedCopy(page, 'Sync to spoke registry');
  await expect(page.getByText('Available offline', { exact: true })).toBeVisible();
  await page.getByText('Show retained image references', { exact: true }).click();
  const retained = (await page.getByRole('list', { name: 'Retained image references' }).locator('code').textContent())!;
  const [retainedRepository, retainedDigest] = new URL('http://' + retained).pathname.split('@');
  expect(retainedRepository).toMatch(/\/upstream\//);
  expect(retainedDigest).toBe(reviewedDigest);
  const local = await page.request.head(manifest(process.env.PLAYWRIGHT_RETAINED_REGISTRY_BACKEND!, retainedRepository!),
    { headers: imageHeaders });
  expect(local.status()).toBe(200);
  expect(local.headers()['docker-content-digest']).toBe(digest);
  const fixtureHub = process.env.PLAYWRIGHT_MARKETPLACE_HUB;
  expect((await page.request.post(fixtureHub + '/fixture/recovery-offline')).status()).toBe(204);
  try {
    await page.reload();
    await expect(sources.getByText(source, { exact: true })).toBeVisible();
    await expect(page.getByText('Available offline', { exact: true })).toBeVisible();
    await page.getByText('Show retained image references', { exact: true }).click();
    await expect(page.getByRole('list', { name: 'Retained image references' }).locator('code')).toHaveText(retained);
    await captureLayout(page, info, 'buyer-receipt-source-offline');
  } finally {
    expect((await page.request.post(fixtureHub + '/fixture/recovery-online')).status()).toBe(204);
  }
  const receipt = page.url();
  await page.goto(deployment);
  return { listingId, repositories, image: hubImage, marketplace: catalog.href, receipt, publisher };
}

async function buildAndDeploy(page: Page, draft: string, run: 'staging' | 'production' | 'update', info: TestInfo) {
  const staging = run !== 'production';
  const environment = staging ? 'staging' : 'production';
  if (run === 'update') {
    await openDeploymentOptions(page);
    await page.getByRole('link', { name: 'Open configuration' }).click();
  }
  else {
    await page.goto(draft);
    if (staging) await page.getByLabel('Environment name').fill(environment);
    await page.getByRole('button', { name: 'Configure environment' }).click();
  }
  const tag = { production: githubFixtureTag, staging: githubFixtureNextTag, update: githubFixtureUpdateTag }[run];
  await expect(page.getByLabel('Git tag')).toHaveValue(githubFixtureTag);
  if (staging) await page.getByLabel('Git tag').selectOption(tag);
  await page.getByRole('button', { name: 'Request build' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  const operation = page.url();
  let filteredHistory: URL | undefined;
  let evidencePath: string | null = null;
  const expectHeading = (name: string, timeout = 15_000) =>
    expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible({ timeout });
  const githubRun = (number: number) => 'https://github.com/' + githubFixtureRepo + '/actions/runs/' + number;
  if (!staging) {
    await expectHeading('Source build failed');
    await expect(page.getByRole('link', { name: 'Open GitHub run' })).toHaveAttribute('href', githubRun(1));
    const evidenceLink = page.getByRole('link', { name: 'View deployment evidence' });
    evidencePath = await evidenceLink.getAttribute('href');
    expect(evidencePath).toBeTruthy();
    const wrongTeam = new URL(operation);
    wrongTeam.searchParams.set('from', '/dashboard/teams/another-team/deployments?environment=production');
    await page.goto(wrongTeam.href);
    await expect(evidenceLink).toHaveAttribute('href', evidencePath!);
    await expect(page.getByRole('link', { name: 'Return to deployments', exact: true })).toHaveCount(0);
    await openSection(page, 'Team', 'Deployments');
    await page.getByRole('combobox', { name: 'App', exact: true }).selectOption({ label: 'Compose from GitHub' });
    await expect(page).toHaveURL(/\/deployments\?appId=[^&]+/);
    await page.getByRole('combobox', { name: 'Environment', exact: true }).selectOption('production');
    await expect(page).toHaveURL(/[?&]environment=production/);
    filteredHistory = new URL(page.url());
    await page.getByRole('link', { name: 'Open blocker', exact: true }).and(page.locator(`a[href^="${evidencePath}?"]`)).click();
    await expectHeading('Build evidence');
    const blocker = page.getByRole('region', { name: 'First blocker' });
    await expect(blocker).toContainText('GitHub reported a failed run.');
    const retryPage = new URL(operation);
    retryPage.searchParams.set('from', filteredHistory.pathname + filteredHistory.search);
    await expect(blocker.getByRole('link', { name: 'Review operation' })).toHaveAttribute('href', retryPage.pathname + retryPage.search);
    await captureLayout(page, info, 'blocked-build-evidence');
    await blocker.getByRole('link', { name: 'Review operation' }).click();
    await expect(page).toHaveURL(retryPage.href);
    await page.getByRole('button', { name: 'Retry build' }).click();
    await expect(page).toHaveURL(retryPage.href);
  }
  await expect(page.getByRole('heading', { name: 'Waiting for verified images', exact: true })).toBeVisible({ timeout: 15_000 });
  const report = await page.request.post(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/fixture/build-report/' +
    new URL(operation).pathname.split('/').at(-1) + '/' + run);
  expect(report.status()).toBe(200);
  const { digest } = await report.json() as { digest: string };
  await expectHeading('Build images verified');
  if (filteredHistory) {
    await expect(page.getByRole('link', { name: 'View deployment evidence' })).toHaveAttribute('href',
      evidencePath + '?' + new URLSearchParams({ from: filteredHistory.pathname + filteredHistory.search }));
    await page.getByRole('link', { name: 'Return to deployments', exact: true }).click();
    await expect(page).toHaveURL(filteredHistory.href);
    await page.getByRole('link', { name: 'View evidence', exact: true }).and(page.locator(`a[href^="${evidencePath}?"]`)).click();
  } else {
    await page.getByRole('link', { name: 'View deployment evidence' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Build evidence' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open GitHub run' })).toHaveAttribute('href', githubRun({ production: 2, staging: 3, update: 4 }[run]));
  await page.getByText('Show exact pins', { exact: true }).click();
  await expect(page.getByText(new RegExp(digest))).toBeVisible();
  await expect(page.getByRole('list', { name: 'Build checks' }).getByText(tag, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open configuration' }).click();
  await page.getByLabel('Hosting connection').selectOption('railway');
  await page.getByLabel('Public access').selectOption('https');
  await page.getByLabel('Container port').selectOption('8080');
  await page.getByLabel('Storage for assets').selectOption('new');
  const sharedIdentity = page.getByRole('checkbox', { name: 'Use Shared Identity', exact: true });
  if (run === 'update') await expect(sharedIdentity).toBeChecked();
  else {
    await expect(sharedIdentity).not.toBeChecked();
    if (staging) await sharedIdentity.check();
  }
  const review = run === 'update' ? 'Save and review staging update' : 'Save and review deployment';
  await page.getByRole('button', { name: review }).click();
  await expect(page.getByRole('heading', { name: 'Review ' + environment + ' deployment' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  if (run === 'staging') await expect(page.getByText(/reserves Shared Identity/)).toBeVisible();
  await expect(page.getByText(digest, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve and deploy' }).click();
  await expectHeading('Deployment verified', 45_000);
  await expect(page.getByText(`Railway reported the reviewed images running in ${environment}.`, { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Deployment verification' })).toContainText(digest);
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  if (run === 'staging') {
    const evidence = page.url();
    await page.getByRole('link', { name: 'Open environment', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Compose from GitHub · Staging' })).toBeVisible();
    const revision = page.getByRole('region', { name: 'Applied revision' });
    await expect(revision).toContainText(tag);
    await expect(revision.getByRole('link', { name: 'Source repository' })).toHaveAttribute('href', `https://github.com/${githubFixtureRepo}/tree/refs/tags/${tag}`);
    await verifyEnvironmentNavigation(page, info);
    await captureLayout(page, info, 'environment-applied-source');
    await page.getByRole('link', { name: 'View deployment', exact: true }).click();
    await expect(page).toHaveURL(evidence);
  }
  return digest;
}

async function verifyEnvironmentNavigation(page: Page, info: TestInfo) {
  const staging = page.url();
  const picker = page.getByLabel('Environment: Staging', { exact: true });
  const production = page.getByRole('link', { name: 'Production', exact: true });
  await picker.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Staging', exact: true })).toHaveAttribute('aria-current', 'page');
  await production.focus();
  await page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  await expect(production).toBeHidden();
  await page.keyboard.press('Enter');
  await production.click();
  await expect(page).toHaveURL(staging.replace(/\/staging$/, '/production'));
  await expect(page.getByRole('region', { name: 'Applied revision' })).toContainText(githubFixtureTag);
  await page.goBack();
  await expect(page).toHaveURL(staging);
  const nav = page.getByRole('navigation', { name: 'Environment navigation' });
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 900 });
  const more = nav.getByLabel('More environment sections', { exact: true });
  await expect(nav.getByRole('link', { name: 'Deployments', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toBeHidden();
  await captureLayout(page, info, 'environment-navigation', { widths: [360], prepare: () => more.click() });
  await more.focus();
  await page.keyboard.press('Enter');
  await nav.getByRole('link', { name: 'Domains', exact: true }).click();
  await expect(page).toHaveURL(staging + '/domains');
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toBeVisible();
  await more.click();
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toHaveCount(1);
  await nav.getByRole('link', { name: 'Configuration', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await nav.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page).toHaveURL(staging);
  await page.setViewportSize(viewport);
}
