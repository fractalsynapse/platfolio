import {expect,type Page} from '@playwright/test';
export async function access(page:Page,go:(id:string)=>Promise<void>) {
  const product=page.frameLocator('#product');
  const main=product.locator('main');
  await go('dashboard-teams-workspace-connections-railway-token-discovery-confirm-122a879a');
  await product.getByRole('button',{name:'Connect Internal Platfolio'}).click();
  await expect(main).toContainText('verified and saved in Vault');
  await go('dashboard-teams-workspace-connections-railway-token-discovery-wrong-workspace-2d14502b');
  await expect(main).toContainText('different Railway workspace');
  const rejected=await page.locator('#product').getAttribute('src');
  await go('dashboard-teams-workspace-connections-railway-token-discovery-replace-90b61fb5');
  await go('dashboard-teams-workspace-connections-railway-token-discovery-wrong-workspace-2d14502b');
  await expect(page.locator('#product')).toHaveAttribute('src',rejected!);
  await expect(main).toContainText('different Railway workspace');
  await main.getByRole('link',{name:'Cancel',exact:true}).click();
  await main.getByRole('link',{name:'Replace token',exact:true}).click();
  await expect(main.getByRole('button',{name:'Check token'})).toBeEnabled();
  await expect(main.locator('input[type=password]')).toHaveValue('example-only-workspace');
  await expect(main).not.toContainText('different Railway workspace');
  await go('dashboard-teams-fractalsynapse-connections-registry-replacement-ready-440511d0');
  await expect(product.locator('#oci-key-token')).toHaveText(/example-only/);
  await product.getByRole('link',{name:'Review revoking the previous key'}).click();
  await expect(product.locator('#oci-key-token')).toHaveCount(0);
  await product.getByRole('button',{name:'Revoke key'}).click();
  await expect(main).toContainText('Revoked');
}
