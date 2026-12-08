import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { site } from './local-mail.ts';

export async function verifyHubFederation(page: Page, info: TestInfo, config: string) {
  const hub = JSON.parse(config) as { issuer: string; project: string; config: string; name: string; password: string };
  assert.match(hub.project, /^platfolio-private-setup-[a-f0-9]{8}$/);
  const methods = site + '/dashboard/account/sign-in-methods';
  const browser = page.context().browser()!;
  const signIn = async (target: Page, name: string, password: string) => {
    await target.locator('#username').fill(name);
    await target.locator('#password').fill(password);
    await target.locator('#kc-login').click();
  };
  const enterHub = async (target: Page) => {
    await expect(target).toHaveURL((url) => url.href.startsWith(hub.issuer + '/protocol/openid-connect/auth'));
    await signIn(target, hub.name, hub.password);
  };
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Sign-in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workspace sign-in' })).toBeVisible();
  await captureLayout(page, info, 'federation-disabled');
  await page.getByRole('link', { name: 'Review enabling' }).click();
  await page.getByRole('button', { name: 'Enable hub sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Hub sign-in is ready' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Back to Sign-in' }).click();
  await page.getByRole('link', { name: 'Open account sign-in methods' }).click();
  await expect(page.getByRole('button', { name: 'Link hub account' })).toBeVisible();
  await captureLayout(page, info, 'federation-unlinked');

  const separate = await browser.newContext();
  try {
    const unaffiliated = await separate.newPage();
    await unaffiliated.goto(methods);
    await unaffiliated.getByRole('link', { name: 'Continue with Platfolio Hub' }).click();
    await enterHub(unaffiliated);
    await expect(unaffiliated.getByRole('status').filter({ hasText: 'This hub account has no access to this workspace.' })).toBeVisible();
    await expect(unaffiliated.locator('#kc-login')).toBeVisible();
  } finally { await separate.close(); }

  await page.getByRole('button', { name: 'Link hub account' }).click();
  await enterHub(page);
  await expect(page.getByRole('status').filter({ hasText: 'Hub account linked.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Unlink', exact: true })).toBeVisible();
  await captureLayout(page, info, 'federation-linked');

  const linkedBrowser = await browser.newContext();
  try {
    const linkedUser = await linkedBrowser.newPage();
    await linkedUser.goto(methods);
    await linkedUser.getByRole('link', { name: 'Continue with Platfolio Hub' }).click();
    await enterHub(linkedUser);
    await expect(linkedUser).toHaveURL(methods);
    await expect(linkedUser.getByText('Hub sign-in uses your existing private account.')).toBeVisible();
    const ownerWorkspace = await page.request.get(site + '/dashboard/teams/workspace');
    const linkedWorkspace = await linkedUser.request.get(site + '/dashboard/teams/workspace');
    expect(ownerWorkspace.status()).toBe(200);
    expect(linkedWorkspace.status()).toBe(200);
    await page.getByRole('link', { name: 'Unlink', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Unlink your hub account?' })).toBeVisible();
    await page.getByRole('button', { name: 'Unlink hub account' }).click();
    await expect(page.getByText('Hub account unlinked.')).toBeVisible();
    await linkedUser.goto(methods);
    await expect(linkedUser.locator('#kc-login')).toBeVisible();
  } finally { await linkedBrowser.close(); }

  await promisify(execFile)('docker', ['compose', '--env-file', '/dev/null', '-p', hub.project, '-f', hub.config, 'stop', 'hub-identity']);
  await assert.rejects(fetch(hub.issuer, { signal: AbortSignal.timeout(1000) }), 'The hub issuer must be offline for the local sign-in check');
  const offline = await browser.newContext();
  try {
    const owner = await offline.newPage();
    await owner.goto(site + '/dashboard/administration?view=sign-in');
    await signIn(owner, 'owner@fixture.test', 'fixture-permanent-owner-password-9876543210');
    await expect(owner.getByRole('heading', { name: 'Workspace sign-in' })).toBeVisible();
    await owner.getByRole('link', { name: 'Review disabling' }).click();
    await owner.getByRole('button', { name: 'Disable hub sign-in' }).click();
    await expect(owner.getByRole('heading', { name: 'Hub sign-in disabled' })).toBeVisible({ timeout: 20_000 });
  } finally { await offline.close(); }
}
