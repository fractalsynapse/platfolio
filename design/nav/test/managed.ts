import { expect, type Page } from '@playwright/test';

// Walk the paths formerly covered by the offline 3.5 canvas replay. Start
// directly only at independent blockers and use product controls from there.
export async function managedBranches(page:Page,go:(id:string)=>Promise<void>) {
  const product=page.frameLocator('#product');
  const main=product.locator('main');
  const follow=async(name:string)=>product.getByRole('link',{name,exact:true}).first().click();
  for (const [platform,current,previous] of [['TreeSeed','0.1.0','0.0.9'],['TreeDX','0.3.0','0.2.0']] as const) {
    await go('managed-app-catalog');
    await follow(platform);
    await follow('Releases');
    await follow(previous);
    await expect(product.locator('h1')).toHaveText(previous);
    await follow('Release '+current);
    await expect(product.locator('h1')).toHaveText(current);
    await main.getByText('Release verification',{exact:true}).click();
    await expect(main.locator('.release-pin')).toBeVisible();
    await main.getByText('Release verification',{exact:true}).click();
    await expect(main.locator('.release-pin')).toBeHidden();
  }
  await go('managed-app-storage-missing');
  await follow('View TreeDX release');
  await follow('Deploy');
  await follow('Review TreeDX deployment');
  await follow('Edit TreeDX configuration');
  await follow('Review TreeDX deployment');
  await follow('Approve and deploy TreeDX');
  await expect(main).toContainText('Shared service ready');
  await follow('Resume TreeSeed install');
  await expect(main.locator('select[name=storage]')).toHaveValue('treedx-team');
  await go('managed-app-storage-choice');
  await follow('Request Archives access');
  await follow('Choose another service');
  await main.locator('select[name=storage]').selectOption('treedx-research');
  await follow('Review deployment');
  await expect(main).toContainText('Research TreeDX');
  await follow('Edit workspace services');
  await expect(main.locator('select[name=storage]')).toHaveValue('treedx-research');
  await go('managed-app-identity-blocked');
  await follow('Open Shared Identity setup');
  await follow('Provision application realm');
  await expect(main.locator('select[name=identity]')).toHaveValue('team-keycloak');
  await go('managed-app-access');
  await main.getByRole('button',{name:'Disconnect recovery'}).click();
  await follow('Connect recovery delegation');
  await expect(main.locator('#recovery-secret')).toHaveValue('local-recovery-example-only');
  await main.locator('#recovery-secret').press('x');
  await expect(main.locator('#recovery-secret')).toHaveValue('local-recovery-example-only');
  await main.getByRole('button',{name:'Verify and save'}).click();
  await expect(main.getByRole('link',{name:'Update recovery delegation'})).toBeVisible();
  await main.getByRole('button',{name:'Review sign-in recovery'}).last().click();
  await follow('Send reset link');
  await expect(main).toContainText('Reset email requested');
  await expect(main).toContainText('Keycloak accepted the request for alex@example.test.');
  await follow('Back to app access');
  await expect(main.locator('.grant-list li')).toHaveCount(2);
  await follow('View storage connection');
  await follow('Review credential rotation');
  await follow('Approve rotation');
  await expect(product.locator('h1')).toHaveText('Credential rotation verified');
  await go('managed-app-invite');
  await main.locator('input[name=address]').fill('alex@example.test');
  await main.getByRole('button',{name:'Send invitation'}).click();
  await expect(main.getByRole('alert')).toContainText('already has access');
  await expect(main.locator('.grant-list li')).toHaveCount(2);
  await go('managed-app-starter-configure');
  await main.locator('select[name=github-repository]').selectOption({index:1});
  await follow('Review starter deployment');
  await expect(main).toContainText('product-engineering/research-web');
  await follow('Edit starter configuration');
  await expect(main.locator('select[name=github-repository]')).toHaveValue('product-engineering/research-web');
}
