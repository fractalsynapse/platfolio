import {expect,type Page} from '@playwright/test';
export async function triage(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  const click=async(name:string)=>main.getByRole('button',{name}).click();
  await go('dashboard-teams-fractalsynapse-support-platfolio-agent-issue-template-35a30529');
  await expect(main.getByText('Issue draft · Preserve verified DNS',{exact:false})).toBeVisible();
  await go('dashboard-teams-fractalsynapse-support-platfolio-feedback-pf-1047-d3ca2c00');
  await main.locator('textarea[name=message]').fill('Which environment shows the missing status?');
  await click('Send response');
  await expect(main).toContainText('Which environment shows the missing status?');
  await go('dashboard-teams-fractalsynapse-support-platfolio-reviews-guided-custom-domains-accept-8a57c7ce');
  await click('Save technical decision');
  await expect(main).toContainText('Track implementation');
  await go('dashboard-teams-fractalsynapse-support-platfolio-reviews-guided-custom-domains-team-credits-draft-candidate-e21f9cd1');
  await click('Approve candidate');
  await expect(main).toContainText('Candidate approved');
  await click('Verify delivery');
  await expect(main).toContainText('Delivery verified');
}
