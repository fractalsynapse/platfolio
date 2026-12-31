import assert from 'node:assert/strict';
import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';

export const creditPath='/priority-credits/feedback/review-dns';
export async function openFunding(page:Page,hub:string,prefix:string,n:number,preset:boolean,stale:boolean) {
  const source=page.url();
  const frame=page.frameLocator('[data-dock-app=feedback]');
  const report=frame.locator('[data-feedback-list]');
  const amount=report.getByRole('spinbutton');
  const request=report.getByRole('button',{name:'Review priority credits',exact:true});
  const link=report.getByRole('link',{name:'Open credit review',exact:true});
  const title='DNS verification status disappears after I reopen Domains';
  const heading=report.getByRole('heading',{name:title,exact:true});
  assert.ok(await heading.isVisible());
  assert.equal(await amount.inputValue(),String(n));
  if (!preset) {
    assert.equal(await link.count(),0);
    await request.click({timeout:3000});
  }
  await link.waitFor({timeout:4000});
  assert.equal(await link.getAttribute('href'),hub+creditPath);
  assert.equal(await link.getAttribute('target'),'_blank');
  const [popup,response]=await Promise.all([
    page.context().waitForEvent('page',{timeout:5000}),
    page.context().waitForEvent('response',{timeout:5000,predicate:r=>r.request().isNavigationRequest() && r.url()===hub+prefix+creditPath}),
    link.click({timeout:3000}),
  ]);
  await popup.waitForLoadState('load');
  assert.equal(popup.url(),hub+prefix+creditPath);
  assert.equal(response.request().method(),'GET');
  assert.equal(response.status(),stale?409:200);
  assert.equal(source,page.url());
  assert.ok(await heading.isVisible());
  assert.equal(await amount.inputValue(),String(n));
  const form=popup.locator('main form[method=post]');
  if (stale) {
    assert.equal(await form.count(),0);
    assert.ok(await popup.getByText('The credit review is unavailable. Reopen it from your feedback panel.',{exact:true}).isVisible());
  } else {
    assert.ok(await popup.getByText('Reserve '+n+' credits for this feedback.',{exact:true}).isVisible());
    assert.equal(await form.locator('[name=teamId]').inputValue(),'fractalsynapse');
    assert.ok(await form.getByText('150 credits available · december-2026 UTC',{exact:true}).isVisible());
    assert.ok(await form.getByRole('button',{name:'Reserve from Fractal Synapse',exact:true}).isEnabled());
  }
  return popup;
}

export function pendingFunding(hub:World,n:number,stale:boolean) {
  const budget=hub.commerce.budget;
  assert.equal(hub.installation.role,'hub');
  assert.equal(hub.intents.size,1);
  assert.deepEqual(hub.intents.get('review-dns'),{id:'review-dns',reportId:'pf-1047',credits:n,confirmed:false,stale});
  assert.equal(hub.reports.get('pf-1047')?.priorityCredits,undefined);
  assert.deepEqual([budget.revision,budget.reserved,budget.usable],[1,0,150]);
}
