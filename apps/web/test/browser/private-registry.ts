import { createHash } from 'node:crypto';
import { readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

const digest = (bytes: Buffer) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

export async function verifyRetainedCopy(page: Page, action = 'Verify retained copy') {
  const receipt = page.url();
  await page.getByRole('button', { name: action, exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole('heading', { name: 'Release available offline' }).count();
  }, { timeout: 20_000 }).toBe(1);
  await page.getByRole('link', { name: 'Back to acquired release' }).click();
  await expect(page).toHaveURL(receipt);
}

export async function repairRetainedCopy(page: Page, request: APIRequestContext) {
  await page.getByText('Show retained image references', { exact: true }).click();
  const reference = page.getByRole('list', { name: 'Retained image references' }).locator('code');
  const original = await reference.innerText();
  const [repository, pinnedDigest] = new URL('http://' + original).pathname.split('@');
  // This backend belongs exclusively to the temporary local Compose rehearsal.
  const manifest = new URL(`/v2${repository}/manifests/${pinnedDigest}`, process.env.PLAYWRIGHT_RETAINED_REGISTRY_BACKEND);
  const headers = { Accept: 'application/vnd.oci.image.manifest.v1+json' };
  expect((await request.delete(manifest.href)).status()).toBe(202);
  expect((await request.get(manifest.href, { headers })).status()).toBe(404);
  await verifyRetainedCopy(page);
  const repaired = await request.get(manifest.href, { headers });
  expect(repaired.status()).toBe(200);
  expect(repaired.headers()['docker-content-digest']).toBe(pinnedDigest);
  await page.getByText('Show retained image references', { exact: true }).click();
  await expect(reference).toHaveText(original);

  const directory = join(process.env.PLAYWRIGHT_RETAINED_STATE_DIRECTORY!, 'retained-marketplace-releases');
  const receiptId = decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1)!);
  const entries = await Promise.all((await readdir(directory)).filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
    .map(async (name) => {
      const file = join(directory, name);
      const record = JSON.parse(await readFile(file, 'utf8')) as { receipt: { id: string } };
      return { file, id: record.receipt.id };
    }));
  const journal = entries.find(({ id }) => id === receiptId);
  expect(journal).toBeDefined();
  // Remove only this receipt's verification record from the disposable worker state.
  const hub = process.env.PLAYWRIGHT_MARKETPLACE_HUB;
  expect((await request.post(hub + '/fixture/recovery-offline')).status()).toBe(204);
  try {
    await unlink(journal!.file);
    await page.reload();
    await verifyRetainedCopy(page, 'Sync to spoke registry');
    await expect(page.getByText('Available offline', { exact: true })).toBeVisible();
    await page.getByText('Show retained image references', { exact: true }).click();
    await expect(reference).toHaveText(original);
  } finally {
    expect((await request.post(hub + '/fixture/recovery-online')).status()).toBe(204);
  }
}

async function readCredential(page: Page) {
  await expect(page.getByRole('heading', { name: 'Save your registry key' })).toBeVisible();
  const username = (await page.locator('#oci-key-username').textContent())!;
  const token = (await page.locator('#oci-key-token').textContent())!;
  const reference = new URL('http://' + (await page.locator('#oci-key-repository').textContent())!);
  return { headers: { authorization: 'Basic ' + Buffer.from(username + ':' + token).toString('base64') }, reference };
}

export async function verifyPrivateRegistryKeys(page: Page, request: APIRequestContext) {
  const registryPage = page.url();
  async function createKey(access: 'pull' | 'push_pull') {
    await page.getByRole('link', { name: 'Create access key' }).click();
    await page.getByRole('textbox', { name: 'Image repository' }).fill('starter-web/ci');
    await page.getByRole('combobox', { name: 'Access', exact: true }).selectOption(access);
    await page.getByRole('button', { name: 'Create key', exact: true }).click();
    const credential = await readCredential(page);
    await page.getByRole('link', { name: 'Done', exact: true }).click();
    await expect(page).toHaveURL(registryPage);
    await expect(page.locator('#oci-key-token')).toHaveCount(0);
    return credential;
  }
  const ci = await createKey('push_pull');
  const endpoint = ci.reference.origin + '/v2' + ci.reference.pathname;
  const configType = 'application/vnd.oci.image.config.v1+json';
  const imageType = 'application/vnd.oci.image.manifest.v1+json';
  const blob = Buffer.from(JSON.stringify({
    os: 'linux', architecture: 'amd64', config: { Labels: { fixture: 'private-ci' } }, rootfs: { type: 'layers', diff_ids: [] },
  }));
  const started = await request.post(endpoint + '/blobs/uploads/', { headers: ci.headers });
  expect(started.status()).toBe(202);
  const upload = new URL(started.headers().location!, ci.reference.origin);
  upload.searchParams.set('digest', digest(blob));
  expect((await request.put(upload.href, { headers: { ...ci.headers, 'content-type': 'application/octet-stream' }, data: blob })).status()).toBe(201);
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: imageType,
    config: { digest: digest(blob), mediaType: configType, size: blob.length }, layers: [] }));
  const pushed = await request.put(endpoint + '/manifests/ci', { headers: { ...ci.headers, 'content-type': imageType }, data: manifest });
  expect(pushed.status()).toBe(201);
  expect(pushed.headers()['docker-content-digest']).toBe(digest(manifest));
  expect((await request.get(endpoint.replace(/\/ci$/, '/other') + '/manifests/ci', { headers: ci.headers })).status()).toBe(404);

  const pull = await createKey('pull');
  const image = endpoint + '/manifests/' + digest(manifest);
  const pulled = await request.get(image, { headers: { ...pull.headers, accept: imageType } });
  expect(pulled.status()).toBe(200);
  expect(await pulled.body()).toEqual(manifest);
  expect((await request.post(endpoint + '/blobs/uploads/', { headers: pull.headers })).status()).toBe(404);
  const row = page.getByRole('listitem').filter({ hasText: 'Push and pull' });
  await row.getByRole('link', { name: 'Review rotation' }).click();
  await expect(page.getByRole('heading', { name: 'Review access key rotation' })).toBeVisible();
  await page.getByRole('button', { name: 'Create replacement key' }).click();
  const replacement = await readCredential(page);
  expect(replacement.reference.href).toBe(ci.reference.href);
  expect((await request.head(image, { headers: { ...ci.headers, accept: imageType } })).status()).toBe(200);
  expect((await request.head(image, { headers: { ...replacement.headers, accept: imageType } })).status()).toBe(200);
  await page.getByRole('link', { name: 'Review revoking the previous key' }).click();
  await expect(page.getByRole('heading', { name: 'Review access key revocation' })).toBeVisible();
  await page.getByRole('button', { name: 'Revoke key', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Registry key revoked.');
  expect((await request.head(image, { headers: { ...ci.headers, accept: imageType } })).status()).toBe(401);
  expect((await request.head(image, { headers: { ...replacement.headers, accept: imageType } })).status()).toBe(200);
  expect((await request.head(image, { headers: { ...pull.headers, accept: imageType } })).status()).toBe(200);
}

export async function saveDisposableRetainedPullKey(page: Page) {
  await page.getByText('Show retained image references', { exact: true }).click();
  const reference = await page.getByRole('list', { name: 'Retained image references' }).locator('code').textContent();
  expect(reference).toMatch(/@sha256:[a-f0-9]{64}$/);
  await expect(page.getByRole('button', { name: 'Copy image reference for web' })).toBeVisible();
  const receipt = page.url();
  await page.getByRole('link', { name: 'Docker and Podman instructions' }).click();
  await expect(page.getByText(/^docker pull /)).toBeVisible();
  await expect(page.getByText(/^podman pull /)).toBeVisible();
  await page.goto(receipt);
  await page.getByText('Show retained image references', { exact: true }).click();
  await page.getByRole('link', { name: 'Create pull key' }).click();
  await expect(page.getByRole('combobox', { name: 'Access', exact: true })).toHaveValue('pull');
  await page.getByRole('button', { name: 'Create key', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Save your registry key' })).toBeVisible();
  const username = await page.locator('#oci-key-username').textContent();
  const token = await page.locator('#oci-key-token').textContent();
  expect(username).toBeTruthy();
  expect(token).toBeTruthy();
  await writeFile(process.env.PLAYWRIGHT_RETAINED_PULL_KEY!, JSON.stringify({ username, token, reference }), { mode: 0o600 });
}

type UpstreamFixture = { origin: string; repository: string; digest: string; username: string; password: string };

async function submitUpstreamRegistry(page: Page, target: UpstreamFixture, capture?: () => Promise<void>) {
  await page.getByRole('link', { name: /^(Connect an existing registry|Verify another registry image)$/ }).click();
  await capture?.();
  await page.getByLabel('HTTPS registry endpoint').fill(target.origin);
  await page.getByLabel('Repository path').fill(target.repository);
  await page.getByLabel('Expected digest').fill(target.digest);
  await page.getByLabel('Username').fill(target.username);
  await page.getByLabel('Pull credential').fill(target.password);
  const [registrySubmission] = await Promise.all([
    page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('/registry?connect=1')),
    page.getByRole('button', { name: 'Verify registry connection' }).click(),
  ]);
  const registryBody = registrySubmission.postData() ?? '';
  expect(registryBody).toContain('encryptedHandoff=v1.');
  expect(registryBody.includes(target.username) || registryBody.includes(target.password)).toBe(false);
}

export async function verifyUpstreamRegistry(page: Page, capture: () => Promise<void>, captureConnected: () => Promise<void>) {
  const unavailable = { origin: 'https://127.0.0.1', repository: 'fixture/verified-app', digest: 'sha256:' + 'a'.repeat(64),
    username: 'local-upstream-fixture', password: 'local-upstream-fixture-credential' };
  await submitUpstreamRegistry(page, unavailable, capture);
  await expect(page.getByRole('heading', { name: 'Registry connection needs attention', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Back to container registry' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Registry storage endpoint' })).toContainText('Verified');
  const configured = process.env.PLAYWRIGHT_UPSTREAM_REGISTRY;
  if (!configured) return;
  const available = JSON.parse(configured) as UpstreamFixture;
  await submitUpstreamRegistry(page, available);
  await expect(page.getByRole('heading', { name: 'Upstream image verified', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Back to container registry' }).click();
  await page.reload();
  await expect(page.getByText(new URL(available.origin).host, { exact: true })).toBeVisible();
  await expect(page.getByText(available.repository + '@' + available.digest, { exact: true })).toBeVisible();
  await expect(page.getByText('Awaiting deployment of this image', { exact: true })).toBeVisible();
  expect((await page.content()).includes(available.password)).toBe(false);
  await captureConnected();
  await submitUpstreamRegistry(page, { ...available, password: 'invalid-fixture-registry-credential' });
  await expect(page.getByRole('heading', { name: 'Registry connection needs attention', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Back to container registry' }).click();
  await expect(page.getByText(available.repository + '@' + available.digest, { exact: true })).toBeVisible();
}
