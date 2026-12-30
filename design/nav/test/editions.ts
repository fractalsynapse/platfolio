import {expect,type Page} from '@playwright/test';
export async function editions(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  const click=(name:string)=>main.getByRole('button',{name,exact:true}).click();
  await go('dashboard-administration-integration-reviews-store-stale-review-331072fe');
  await expect(main.getByRole('alert')).toContainText('This release changed');
  await go('dashboard-administration-integration-reviews-store-community-verified-40477f79');
  await click('Approve and publish');
  await expect(main).toContainText('published');
  await click('Withdraw');
  await expect(main).toContainText('withdrawn');
  await go('dashboard-teams-product-engineering-publishing-field-notes-edit-listing-d4ffe5ed');
  await main.locator('input[name=title]').fill('Field Notes for research');
  await click('Save listing');
  await expect(main.locator('h1')).toContainText('Field Notes for research');
  await go('dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-021-ready-c46dbb2d');
  await expect(main).toContainText('Available offline');
  await main.getByRole('link',{name:'Configure deployment'}).click();
  await expect(main).toContainText('Prepare acquired app');
  await expect(main).toContainText('Field Notes 0.2.1');
  await expect(main.getByRole('button',{name:'Verify release images'})).toBeVisible();
  await go('dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-023-access-blocked-e2fa7e9b');
  await click('Retry registry copy');
  await expect(main.locator('.title-status .status-chip')).toHaveText('Verified',{timeout:16000});
  await main.getByRole('link',{name:'Acquisition receipt'}).first().click();
  await expect(main).toContainText('Ready to deploy');
  await go('publishing-tagged-compose-blocked');
  await click('Review exact release');
  await expect(main.getByRole('alert')).toContainText('public registry');
  await go('publishing-tagged-compose');
  await expect(main.getByLabel('Git tag')).toHaveValue('0.0.0-platfolio.63db8d5.ghcr');
  await click('Review exact release');
  await expect(main.getByRole('heading',{name:'Review publication'})).toBeVisible();
  await expect(main).toContainText('63db8d56eeaf6587d6a2e9164cc7e45f3633ed87');
  await expect(main).toContainText('ghcr.io/fractalsynapse/treedx@sha256:b283b839');
  await click('Approve and publish');
  await expect(main.getByRole('heading',{name:'Release published'})).toBeVisible({timeout:16000});

}
