import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

export async function verifyNotificationSettings(page: Page, info: TestInfo) {
  const settings = '/dashboard/account/notifications';
  await page.goto(settings);
  await expect(page.getByRole('heading', { name: 'Notification preferences' })).toBeVisible();
  await page.getByLabel('Send by email').check();
  await expect(page.getByRole('status').filter({ hasText: 'Notification settings saved.' })).toBeVisible();
  await expect(page.getByLabel('Send by email')).toBeChecked();
  await page.getByRole('link', { name: 'Add rule' }).click();
  const editor = page.getByRole('form', { name: 'Add notification rule' });
  await expect(editor.getByRole('combobox', { name: 'Source', exact: true })).toHaveValue('managed');
  await editor.getByRole('combobox', { name: 'Email frequency' }).selectOption('daily');
  await expect(editor.getByText(/Outage opened · .*Daily digest/)).toBeVisible();
  await editor.getByRole('button', { name: 'Save rule' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Notification settings saved.' })).toBeVisible();
  const row = page.getByRole('listitem').filter({ has: page.getByText('Outage opened', { exact: true }) });
  await expect(row).toContainText('Daily digest');
  await captureLayout(page, info, 'notification-preferences');
  await row.getByRole('button', { name: 'Pause Outage opened rule' }).click();
  await expect(row.getByRole('button', { name: 'Resume Outage opened rule' })).toBeVisible();
  await row.getByRole('button', { name: 'Resume Outage opened rule' }).click();
  await expect(row.getByRole('button', { name: 'Pause Outage opened rule' })).toBeVisible();
  await row.getByRole('link', { name: 'Edit Outage opened rule' }).click();
  const edited = page.getByRole('form', { name: 'Edit notification rule' });
  await expect(edited.getByRole('combobox', { name: 'Email frequency' })).toHaveValue('daily');
  await captureLayout(page, info, 'notification-editor');
  await edited.getByRole('button', { name: 'Remove rule' }).click();
  await expect(page.getByText('No notification rules yet.')).toBeVisible();
}
