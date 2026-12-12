import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

export async function verifyPublisherDecisions(page: Page, info: TestInfo, published: {
  publisher: string; marketplace: string; listingId: string;
}) {
  const buyer = new URL(published.marketplace);
  buyer.searchParams.set('listing', published.listingId);
  const date = await page.evaluate(() => {
    const end = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const local = new Date(end.getTime() - end.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
  });
  await page.goto(published.publisher);
  await page.getByRole('link', { name: 'Buyer coverage', exact: true }).click();
  const fillGrant = async () => {
    await page.getByLabel('Buyer team ID').fill(process.env.PLAYWRIGHT_MARKETPLACE_BUYER_TEAM!);
    await page.getByLabel('Coverage ends').fill(date);
  };
  await captureLayout(page, info, 'publisher-buyer-coverage', { prepare: fillGrant });
  await fillGrant();
  await page.getByRole('button', { name: 'Review coverage grant', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review buyer coverage', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve coverage change', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Buyer coverage verified', exact: true })).toBeVisible();
  await page.goto(buyer.href);
  await expect(page.getByRole('region', { name: 'Upgrade coverage' }).getByText('Active', { exact: true })).toBeVisible();
  await page.goto(published.publisher);
  await page.getByRole('link', { name: 'Buyer coverage', exact: true }).click();
  await page.getByLabel('Buyer team ID').fill(process.env.PLAYWRIGHT_MARKETPLACE_BUYER_TEAM!);
  await page.getByRole('button', { name: 'Review revocation', exact: true }).click();
  await page.getByRole('button', { name: 'Approve coverage change', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Buyer coverage verified', exact: true })).toBeVisible();
  await page.goto(buyer.href);
  await expect(page.getByRole('region', { name: 'Upgrade coverage' }).getByText('Revoked', { exact: true })).toBeVisible();

  await page.goto(published.publisher);
  await page.getByRole('link', { name: 'Listing visibility', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Listing visibility', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review retirement', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review listing retirement', exact: true })).toBeVisible();
  await captureLayout(page, info, 'publisher-listing-retirement-review');
  await page.getByRole('button', { name: 'Retire Compose from GitHub', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Listing visibility verified', exact: true })).toBeVisible();
  await captureLayout(page, info, 'publisher-listing-retirement-verified');
  await page.getByRole('link', { name: 'Back to listing', exact: true }).click();
  await expect(page.getByText('Retired', { exact: true })).toBeVisible();
}
