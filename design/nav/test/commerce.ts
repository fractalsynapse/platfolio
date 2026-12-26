import { expect, type Page } from '@playwright/test';

export async function commerce(page:Page,go:(id:string)=>Promise<void>) {
  const product=page.frameLocator('#product');
  const main=product.locator('main');
  const click = (name:string)=>product.getByRole('button',{name,exact:true}).click();
  await go('dashboard-teams-harbor-studio-orders-review-246bc622');
  await click('Continue to Stripe');
  await click('Confirm payment');
  await expect(main).toContainText('Verifying payment');
  await click('Check payment status');
  await expect(main).toContainText('receipt-pf-');
  await page.reload();
  await expect(main).toContainText('Fulfilled');
  await go('dashboard-teams-harbor-studio-orders-pf-1051-payment-due-ad661015');
  await product.getByRole('link',{name:'Pay on Stripe'}).click();
  await click('Confirm payment');
  await expect(main).toContainText('renewing');
  await expect(main).not.toContainText('Pay on Stripe');
  await click('Review stopping renewal');
  await click('Cancel renewal');
  await expect(main.locator('.title-status .status-chip')).toHaveText('Verified',{timeout:15000});
  await go('dashboard-teams-fractalsynapse-seller-sales-pf-1048-00935797');
  await product.getByText('Prepare a refund',{exact:true}).click();
  await click('Review refund');
  await expect(main).toContainText('Return $1.00 on pf-1048');
  await click('Refund payment');
  await expect(main.locator('.title-status .status-chip')).toHaveText('Verified',{timeout:15000});
}
