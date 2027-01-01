import { expect, type Page } from '@playwright/test';

type Select = (id: string) => Promise<void>;

// Exercise the controls shipped by the gateway. Switching to a different
// installation or resuming a prepared draft is recorded as a direct entry.
export async function managedBranches(page: Page, go: Select) {
  const product = page.frameLocator('#product');
  const main = product.locator('main');
  const follow = async (name: string) => main.getByRole('link', { name, exact: true }).first().click();
  const submit = async (name: string) => main.getByRole('button', { name, exact: true }).first().click();
  for (const [platform, current, previous] of [
    ['TreeSeed', '0.1.0', '0.0.9'],
    ['TreeDX', '0.3.0', '0.2.0'],
  ] as const) {
    await go('managed-app-catalog');
    await follow(platform);
    await expect(main).toContainText('Select release ' + current);
    await go('managed-app-' + platform.toLowerCase() + '-listing');
    await follow('Releases');
    await follow(previous);
    await expect(main.locator('h1')).toHaveText(previous);
    await follow('View latest release');
    await expect(main.locator('h1')).toHaveText(current);
    const details = main.locator('details.release-verification');
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open', '');
    await details.locator('summary').click();
    await expect(details).not.toHaveAttribute('open', '');
  }
  await go('managed-app-storage-missing');
  await expect(main).toContainText('Deploy a compatible service');
  await expect(main.locator('[name=dependency-storage] option')).toHaveCount(1);
  await go('managed-app-provider-configure');
  await submit('Continue to workspace services');
  await submit('Review deployment');
  await expect(main).toContainText('TreeDX · Production');
  await submit('Approve and deploy');
  await expect(main.locator('h1')).toHaveText('Deployment verified', { timeout: 22000 });
  await go('managed-app-storage-choice');
  await submit('Review deployment');
  await expect(main).toContainText('Wait for the service owner');
  await expect(main).toContainText('Check Archives approval');
  await go('managed-app-identity-blocked');
  await expect(main.locator('[name=dependency-identity]')).toHaveValue('team-identity');
  await expect(main.locator('[name=dependency-identity] option')).toHaveCount(2);
  await go('managed-app-configure-services');
  await main.locator('[name=dependency-identity]').selectOption({ label: 'Team Keycloak' });
  await expect(main.locator('[name=dependency-identity]')).toHaveValue(/team-keycloak/);
  await go('managed-app-access');
  await submit('Disconnect recovery');
  await follow('Connect recovery delegation');
  const secret = main.locator('#recovery-secret');
  await expect(secret).toHaveValue('local-recovery-example-only');
  await secret.press('x');
  await expect(secret).toHaveValue('local-recovery-example-only');
  await submit('Verify and save');
  await expect(main.getByRole('link', { name: 'Update recovery delegation' })).toBeVisible();
  await submit('Review sign-in recovery');
  await expect(main).toContainText('alex@example.test');
  await submit('Send recovery email');
  await expect(main.locator('h1')).toHaveText('Recovery email requested');
  await follow('Back to app access');
  await expect(main).toContainText('alex@example.test');
  await go('managed-app-invite');
  await main.locator('input[name=address]').fill('alex@example.test');
  await main.locator('select[name=role]').first().selectOption('member');
  await submit('Send invitation');
  await expect(main).toContainText('already has access');
  await go('managed-app-starter-configure');
  // The same review session survives a change of viewport.
  const displayName = 'Design library ' + (await page.locator('#viewport').inputValue());
  await main.locator('input[name=displayName]').fill(displayName);
  await main.locator('select[name=repository]').selectOption('platfolio-fixtures/research-web');
  await submit('Review starter import');
  await expect(main).toContainText(displayName);
  await expect(main).toContainText('Staging and Production');
}

export async function deployment(page: Page, go: Select) {
  const product = page.frameLocator('#product');
  const main = product.locator('main');
  const follow = async (name: string) => main.getByRole('link', { name, exact: true }).first().click();
  const submit = async (name: string) => main.getByRole('button', { name, exact: true }).first().click();
  await go('managed-app-install');
  await submit('Continue to workspace services');
  await expect(main.locator('[name=dependency-storage]')).toHaveValue(/treedx/);
  const admin = main.locator('[name=firstAdministrator]');
  await admin.fill('invalid');
  await submit('Review deployment');
  await expect(admin).toBeFocused();
  await admin.fill('reviewer@example.test');
  await submit('Review deployment');
  await expect(main).toContainText('reviewer@example.test');
  const committed=await page.evaluate(()=>({
    saved:history.state?.url,
    visible:(document.querySelector('#product') as HTMLIFrameElement).contentWindow!.location.href.slice(location.origin.length),
  }));
  expect(committed.visible).toContain('/dashboard/changes/');
  expect(committed.saved).toBe(committed.visible);
  await page.reload();
  await expect(main).toContainText('reviewer@example.test');
  await submit('Approve and deploy');
  await expect(main.locator('h1')).toHaveText('Deployment verified', { timeout: 22000 });
  await expect(main).toContainText('The mail relay accepted the invitation');
  await follow('Open App access');
  await expect(main).toContainText('reviewer@example.test');
  await follow('Invite app user');
  await main.locator('[name=address]').fill('reader@example.test');
  await main.locator('select[name=role]').first().selectOption('member');
  await submit('Send invitation');
  await expect(main).toContainText('Invitation created');
  await expect(main).toContainText('reader@example.test');
  await submit('Review removal');
  await expect(main).toContainText('reader@example.test');
  await submit('Remove app access');
  await expect(main.locator('h1')).toHaveText('App access revocation verified');
  await follow('Back to app access');
  await expect(main).toContainText('reviewer@example.test');
  const removed = main.locator('li').filter({ hasText: 'reader@example.test' });
  await expect(removed).toContainText('Revoked');
  await expect(removed.getByRole('button')).toHaveCount(0);
  await go('managed-app-hosting-blocked');
  await expect(main).toContainText('Connect a hosting provider');
  await go('managed-app-hosting-repair');
  await submit('Check token');
  await expect(main).toContainText('Internal Platfolio');
  await submit('Save replacement token');
  await expect(main).toContainText('Verified');
  await go('managed-app-resize-service');
  await main.locator('select[name=service]').selectOption('keycloak');
  await main.locator('[name=memoryMiB]').fill('2048');
  await submit('Review memory change');
  await expect(main).toContainText('2048 MiB');
  await submit('Approve memory change');
  await expect(main.locator('h1')).toHaveText('Cold redeploy verified', { timeout: 22000 });
  await expect(main).toContainText('2048 MiB');
  await go('managed-app-rotation-retry');
  await submit('Retry cold redeploy');
  await expect(main.locator('h1')).toContainText('Cold redeploy verified', { timeout: 22000 });
  await expect(main).toContainText('TreeDX credential verified');
}
