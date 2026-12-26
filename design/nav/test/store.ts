import {expect,type Page} from '@playwright/test';
export async function store(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  const button=(name:string)=>main.getByRole('button',{name,exact:true}).first();
  await go('dashboard-teams-fractalsynapse-marketplace-integrations-railway-update-blocked-2602a0a3');
  await expect(button('Update integration')).toBeDisabled();
  await go('dashboard-teams-product-engineering-marketplace-integrations-npm-blocked-1b294afb');
  await expect(main.getByRole('alert')).toContainText('Unsupported integration SDK');
  await main.locator('input[name=package]').fill('@northline/dns');
  await main.locator('input[name=version]').fill('1.3.0');
  await button('Validate package').click();
  await expect(main).toContainText('Package verified');
  await main.locator('select[name=platformId]').selectOption('product-engineering-workbench');
  await button('Review activation').click();
  await button('Enable integration').click();
  await expect(main.getByText('Verified',{exact:true}).first()).toBeVisible({timeout:18000});
  await main.getByRole('link',{name:'Installed integrations'}).first().click();
  await expect(main).toContainText('@northline/dns');
  await main.getByText('Manage',{exact:true}).first().click();
  await button('Review disable').click();
  await button('Disable integration').click();
  await expect(main.getByText('Verified',{exact:true}).first()).toBeVisible({timeout:18000});
  await main.getByRole('link',{name:'Installed integrations'}).first().click();
  await expect(main).toContainText('Disabled');
}
