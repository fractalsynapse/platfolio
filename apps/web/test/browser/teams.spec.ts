import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const origin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173').origin;
const mailpit = new URL(process.env.PLAYWRIGHT_MAILPIT_ORIGIN ?? 'http://localhost:8025').origin;
test.skip(!['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Uses local Compose operator fixtures.');

async function signIn(page: Page, username: string) {
  await page.goto(origin + '/sign-in');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/dashboard');
}

async function createTeam(page: Page) {
  const slug = 'workspace-' + randomUUID().slice(0, 12);
  const displayName = 'Local studio ' + slug.slice(-8);
  await page.getByRole('link', { name: 'Create team', exact: true }).first().click();
  await page.getByLabel('Team name', { exact: true }).fill(displayName);
  await page.getByLabel('Team address', { exact: true }).fill(slug);
  await page.getByRole('button', { name: 'Create team', exact: true }).click();
  const destination = origin + '/dashboard/teams/' + slug;
  await expect(page).toHaveURL(destination);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(displayName);
  return { destination, displayName };
}

test('a team created from the dashboard is visible to its owner and hidden from another operator', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const { destination, displayName } = await createTeam(page);
  await page.goto(origin + '/dashboard');
  await page.getByRole('link', { name: displayName, exact: true }).first().click();
  await expect(page).toHaveURL(destination);

  const outside = await browser.newContext();
  try {
    const visitor = await outside.newPage();
    await signIn(visitor, 'hire');
    const result = await visitor.goto(destination);
    expect(result?.status()).toBe(404);
    await expect(visitor.getByText(displayName, { exact: true })).toHaveCount(0);
  } finally {
    await outside.close();
  }
});

test('a verified invitee sees the named team and explicitly accepts membership', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const { destination, displayName } = await createTeam(page);
  await page.getByRole('link', { name: 'Members', exact: true }).click();
  await page.getByRole('link', { name: 'Manage invitations' }).click();
  await page.getByLabel('Email address', { exact: true }).fill('hire@example.com');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  const delivered = page.getByRole('listitem').filter({ hasText: 'hire@example.com' });
  await expect(delivered).toContainText('email sent');
  await expect.poll(async () => {
    const result = await fetch(mailpit + '/api/v1/search?' + new URLSearchParams({ query: 'to:hire@example.com' }));
    const inbox = await result.json() as { messages: { Snippet: string }[] };
    return inbox.messages.some(({ Snippet }) => Snippet.includes(displayName));
  }).toBe(true);

  const invitee = await browser.newContext();
  try {
    const incoming = await invitee.newPage();
    await signIn(incoming, 'hire');
    expect((await incoming.goto(destination))?.status()).toBe(404);
    await incoming.goto(origin + '/dashboard');
    await incoming.getByRole('listitem').filter({ hasText: displayName }).getByRole('link', { name: 'Review invitation' }).click();
    await expect(incoming.getByText(displayName, { exact: true })).toBeVisible();
    await incoming.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(incoming).toHaveURL(destination);
    await expect(incoming.getByText('Team member', { exact: true })).toBeVisible();
  } finally {
    await invitee.close();
  }
});

test('the team profile publishes only fields the owner chose to make public', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const { destination, displayName } = await createTeam(page);
  const slug = new URL(destination).pathname.split('/').at(-1)!;
  const publicProfile = origin + '/teams/' + slug;
  const outside = await browser.newContext();
  try {
    const reader = await outside.newPage();
    expect((await reader.goto(publicProfile))?.status()).toBe(404);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByLabel('Description', { exact: true }).fill('A small studio building useful software.');
    await page.getByLabel('Publish team profile').check();
    await page.getByRole('button', { name: 'Save team settings' }).click();
    await expect(page.getByRole('status')).toHaveText('Team settings saved.');
    await reader.goto(publicProfile);
    await expect(reader.getByRole('heading', { level: 1 })).toHaveText(displayName);
    await expect(reader.getByText('A small studio building useful software.')).toBeVisible();
    await expect(reader.getByText('adrian@example.com', { exact: true })).toHaveCount(0);
    await page.getByLabel('Publish team profile').uncheck();
    await page.getByRole('button', { name: 'Save team settings' }).click();
    await expect(page.getByRole('status')).toHaveText('Team settings saved.');
    expect((await reader.goto(publicProfile))?.status()).toBe(404);
  } finally {
    await outside.close();
  }
});

test('switching between owned teams keeps the settings section', async ({ page }) => {
  await signIn(page, 'adrian');
  const first = await createTeam(page);
  await page.goto(origin + '/dashboard');
  const second = await createTeam(page);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(second.destination + '/settings');
  await page.locator('.workspace-switcher summary').click();
  await page.getByRole('navigation', { name: 'Switch team' }).getByRole('link', { name: first.displayName, exact: true }).click();
  await expect(page).toHaveURL(first.destination + '/settings');
  await expect(page.getByLabel('Team name', { exact: true })).toHaveValue(first.displayName);
});
