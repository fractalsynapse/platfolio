import assert from 'node:assert/strict';
import { expect, type Browser, type Page, type TestInfo } from '@playwright/test';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { captureLayout } from './capture-layout.ts';

interface Operator { email: string; label: string; password: string; subject: string }

async function localTeamOperators() {
  const { issuer, operators } = JSON.parse(process.env.PLAYWRIGHT_HANDOVER_OPERATORS!) as { issuer: string; operators: Operator[] };
  const { database, teamId } = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE!) as { database: string; teamId: string };
  const store = new PostgresStore({ connectionString: database });
  try {
    return await Promise.all(operators.map(async (operator) => {
      const person = await store.resolvePerson({ issuer, subject: operator.subject, label: operator.label });
      assert.ok(person.ok);
      const id = person.value.person.id;
      assert.ok((await store.putTeamMember({ teamId, personId: id, role: 'member' })).ok);
      return { ...operator, id };
    }));
  } finally {
    await store.close();
  }
}

async function signIn(browser: Browser, destination: string, operator: Operator) {
  const account = await browser.newContext();
  try {
    const page = await account.newPage();
    await page.goto(destination);
    await page.locator('#username').fill(operator.email);
    await page.locator('#password').fill(operator.password);
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(destination);
    return page;
  } catch (error) {
    await account.close();
    throw error;
  }
}

export async function verifyRegistryHandoverInBrowser(page: Page, info: TestInfo) {
  const deployment = page.url();
  const lifecycle = deployment.split('/deployments/')[0] + '/lifecycle';
  const [recipient, other] = await localTeamOperators();
  assert.ok(recipient && other);
  await page.goto(lifecycle);
  await page.getByRole('link', { name: 'Create checkpoint', exact: true }).click();
  await page.getByRole('button', { name: 'Create checkpoint', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checkpoint verified' })).toBeVisible({ timeout: 25_000 });
  await page.getByRole('link', { name: 'View restore point' }).click();
  const checkpoint = new URL(page.url()).searchParams.get('point');
  assert.ok(checkpoint);
  await page.getByRole('link', { name: 'Back to Lifecycle' }).click();
  await page.getByRole('link', { name: 'Prepare handover', exact: true }).click();
  await page.getByLabel('Next operator').selectOption(recipient.id);
  await page.getByRole('textbox', { name: 'Destination (required)', exact: true }).fill('Team recovery workspace');
  await page.getByLabel('Verified restore point').selectOption(checkpoint);
  await page.getByRole('button', { name: 'Review handover' }).click();
  await expect(page.getByRole('heading', { name: 'Review app handover' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Registry delivery' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve handover' }).click();
  await expect(page.getByRole('heading', { name: 'Starter Web OCI handover' })).toBeVisible();
  await expect(page.getByText('Waiting for Handover recipient to verify the destination.')).toBeVisible();
  const operation = page.url();
  const browser = page.context().browser()!;
  const sameTeam = await signIn(browser, operation, other);
  try {
    await expect(sameTeam.getByRole('heading', { name: /Page unavailable/ })).toBeVisible();
  } finally {
    await sameTeam.context().close();
  }
  const operator = await signIn(browser, operation, recipient);
  try {
    await expect(operator.getByRole('heading', { name: 'Starter Web OCI handover' })).toBeVisible();
    const cli = operator.getByText('Docker and Podman instructions', { exact: true });
    await cli.click();
    await expect(operator.getByText(/^podman pull /)).toBeVisible();
    await cli.click();
    await expect(operator.getByText('Retain in destination registry', { exact: true })).toBeVisible();
    await captureLayout(operator, info, 'registry-first-app-handover');
    const verify = operator.getByRole('button', { name: 'Record verification', exact: true });
    await expect(verify).toBeDisabled();
    await operator.getByLabel('Exact images retained', { exact: true }).check();
    await operator.getByLabel('Data restored', { exact: true }).check();
    await operator.getByRole('combobox', { name: 'Identity', exact: true }).selectOption('not_applicable', { timeout: 5_000 });
    await operator.getByRole('combobox', { name: 'Dependencies', exact: true }).selectOption('confirmed', { timeout: 5_000 });
    await operator.getByLabel('Application healthy', { exact: true }).check();
    await expect(verify).toBeEnabled();
    await verify.click();
    await expect(operator.getByText('Destination verified', { exact: true })).toBeVisible();
    await captureLayout(operator, info, 'registry-first-app-handover-verified');
  } finally {
    await operator.context().close();
  }
  await page.reload();
  await expect(page.getByText('Destination verified', { exact: true })).toBeVisible();
  await page.goto(deployment);
  await expect(page.getByRole('heading', { name: 'Deployment complete' })).toBeVisible();
}
