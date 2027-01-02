import { expect,type Page } from '@playwright/test';

export async function priorities(page:Page,go:(key:string)=>Promise<void>) {
  const frame=page.frameLocator('#product');
  const budget=frame.getByRole('region',{name:'Team budget'});
  const save=frame.getByRole('button',{name:'Save team ballot'});
  await go('dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-stale-ece064ca');
  await expect(budget).toContainText('team ballot changed');
  await expect(save).toBeDisabled();
  await frame.getByRole('button',{name:'Discard draft'}).click();
  await go('dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-review-4988097f');
  await expect(frame.locator('details [data-credits="guided-custom-domains"]')).toHaveValue('7');
  await save.click();
  await expect(budget).toContainText('Team ballot saved');
  await page.reload();
  await expect(budget).toContainText('141 credits available');
  await go('dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-first-use-77d6ddfa');
  await expect(budget).toContainText('150 credits available');
  await go('proposals-guided-custom-domains-personal-review-a1f1fe8a');
  await expect(frame.locator('main form[method=post]')).toHaveCount(0);
  await expect(frame.locator('main')).toContainText('Personal ballots are closed');
  await frame.getByRole('link',{name:'Team priorities'}).click();
  await expect(budget).toContainText('141 credits available');
  const first = frame.locator('details [data-credits="guided-custom-domains"]');
  const second = frame.locator('details [data-credits="dns-alert"]');
  await expect(first).toHaveValue('5');
  await expect(second).toHaveValue('4');
  await first.fill('7');
  await second.fill('2');
  await save.click();
  await expect(budget).toContainText('Team ballot saved');
  await page.reload();
  await expect(first).toHaveValue('7');
  await expect(second).toHaveValue('2');
  await expect(budget).toContainText('141 credits available');
}
