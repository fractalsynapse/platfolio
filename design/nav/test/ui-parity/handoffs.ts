import { strict as assert } from 'node:assert';
import type { Page } from '@playwright/test';
import { enrollmentScenarios } from '../../../fixtures/scenarios/enrollment.ts';

// An application account does not give a visitor operator access. Verify the
// app/issuer document separately from the paired, authenticated gateway pages.
const required = {
  reporter: 'header [data-feedback-toggle]',
  invitation: 'a[href$="enroll=create"]',
  accept: 'button[value="accept"]',
  denied: '[role="alert"]',
  projects: 'button[value="sign-out"]',
  registration: 'a[href$="enroll=register"]',
  entry: 'a[href$="enroll=login"]',
  login: '#kc-login',
  create: '#kc-register-form',
  register: '#kc-register-form',
  email: 'main form button',
  verify: 'main form button',
};

export async function verifyHandoff(
  page: Page,
  scenario: string,
  url: string,
  web: string,
  destination: () => string | undefined,
) {
  const receipt = scenario === 'edition-sign-in';
  const phase =
    scenario === 'report-external'
      ? 'reporter'
      : receipt
        ? 'login'
        : enrollmentScenarios[scenario as keyof typeof enrollmentScenarios].phase;
  if (!receipt && phase !== 'reporter') assert.equal(new URL(url).searchParams.get('enroll'), phase);
  const response = await page.goto(url);
  assert.equal(response?.status(), 200);
  assert.equal(page.url(), url);
  assert.equal(await page.locator('[data-preview-error]').count(), 0);
  // Check the actual production authorization handoff without following it to an issuer.
  const target = new URL(web);
  const challenge = await fetch(target, { redirect: 'manual' });
  assert.equal(challenge.status, 303);
  assert.equal(destination(), target.pathname);
  assert.equal(
    new URL(challenge.headers.get('location')!).pathname.endsWith('/protocol/openid-connect/auth'),
    true,
  );
  const selector = required[phase];
  for (const theme of ['light', 'dark'] as const)
    for (const width of [1440, 768, 360]) {
      await page.setViewportSize({ width, height: 950 });
      await page.emulateMedia({ colorScheme: theme });
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await page.locator(selector).first().waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(await page.locator(receipt ? '#kc-content' : 'main').count(), 1);
      assert.equal(await page.locator('[data-region="scope"]').count(), 0);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Overflow on ' + phase + ' at ' + width,
      );
    }
}
