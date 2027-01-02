// Run only after preparing the exact evidence. Use the test server's
// temporary directory even for the positive confirmation path.
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {start} from '../nav/test/server.ts';
const server=await start('design/nav/dist/server/entry.mjs',undefined,'/viewer','spoke',false,false,undefined,true);
try{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    const snapshot=page.waitForResponse(r=>r.url().endsWith('/viewer-reviews'));
    await page.goto(server.origin+'/viewer?change=copyright#workspace-home');
    const info=await (await snapshot).json();
    assert.equal(info.isolated,true);
    assert.equal(info.reviewer,'Fixture reviewer');
    const changes=page.locator('.change-review');
    await expect(changes).toContainText('Paired behavior and presentation verified');
    await expect(changes).toContainText('1 inspected');
    await changes.getByRole('button',{name:'Accept shared change'}).click();
    const dialog=page.getByRole('dialog',{name:'Confirm shared change'});
    const submit=dialog.getByRole('button',{name:'Confirm approval'});
    await dialog.getByLabel('Confirm Git display name').fill('Fixture reviewer');
    await expect(submit).toBeDisabled();
    await dialog.getByLabel('Approval scope').selectOption('one');
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(changes).toContainText('Approved');
    await page.reload();
    await expect(changes).toContainText('Approved');
    await expect(changes).toContainText('0 combinations promoted');
    await changes.getByRole('button',{name:'Next representative'}).click();
    await expect(changes.getByRole('button',{name:'Accept shared change'})).toBeVisible();
    console.log('Isolated decision persisted, adjacent variant pending and overlapping references unchanged');
  }finally{await browser.close()}
}finally{await server.stop()}
