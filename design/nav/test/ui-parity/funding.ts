import {allocation,respondedAt,responseMessage} from '../../../fixtures/operations/report-settlement.ts';
import assert from 'node:assert/strict';
import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';

export const creditPath='/priority-credits/feedback/review-dns';
export async function openFunding(page:Page,hub:string,prefix:string,n:number,preset:boolean,stale:boolean,paid=false) {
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
    assert.ok(await form.getByText((paid?'50':'150')+' credits available · december-2026 UTC',{exact:true}).isVisible());
    assert.ok(await form.getByRole('button',{name:'Reserve from Fractal Synapse',exact:true}).isEnabled());
  }
  return popup;
}

export function pendingFunding(hub:World,n:number,stale:boolean,paid=false) {
  const budget=hub.commerce.budget;
  assert.equal(hub.installation.role,'hub');
  assert.equal(hub.intents.size,1);
  assert.deepEqual(hub.intents.get('review-dns'),{id:'review-dns',reportId:'pf-1047',credits:n,confirmed:false,stale});
  assert.equal(hub.reports.get('pf-1047')?.priorityCredits,undefined);
  assert.deepEqual([budget.revision,budget.reserved,budget.usable],[1,0,paid?50:150]);
}

export async function reopenReport(page:Page,prefix:string,receipt:'confirmed'|'stale'|import('../../../fixtures/operations/report-settlement.ts').Outcome,hub?:string) {
  const path='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains';
  const url=page.url();
  assert.equal(new URL(url).pathname,prefix+path);
  const report=page.frameLocator('[data-dock-app=feedback]').locator('[data-feedback-list]');
  const name='DNS verification status disappears after I reopen Domains';
  const heading=report.getByRole('heading',{name,exact:true});
  assert.ok(await heading.isVisible());
  await report.getByRole('button',{name:'Back to my feedback',exact:true}).click();
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/embed/support/platfolio/transport') && r.request().method()==='POST' &&
      r.request().postDataJSON()?.action==='detail'),
    report.getByRole('button',{name,exact:true}).click(),
  ]);
  assert.equal(response.status(),200);
  const detail=await response.json();
  const requested=response.request().postDataJSON().id;
  const expected=prefix?'pf-1047':'00000000-0000-4000-8000-000000001047';
  assert.equal(requested,expected,'Requested '+requested+' and received '+detail.id+' for '+receipt);
  assert.equal(detail.id,expected,'Returned report id '+detail.id+' keys '+Object.keys(detail));
  assert.equal(detail.message,name,'Returned report title '+detail.message);
  if (allocation(receipt)) {
    const one=receipt==='one',used=receipt==='use';
    const state=one?'reserved':used?'support_used':'converted';
    const status=one?'clarification_needed':used?'under_review':receipt==='deliver'?'delivered':'proposed';
    const proposal=one||used?undefined:'guided-custom-domains';
    const linked=receipt==='merge'?'keep-dns-verification-status':proposal;
    const c=detail.priorityCredits;
    assert.equal(detail.status,status);
    assert.deepEqual([c.id,c.state,c.activeCredits,c.credits,c.periodId,c.revision,c.proposalId,c.supportUsedAt],
      ['reservation-dns',state,one?1:3,one?1:3,'december-2026',one?1:used?2:3,proposal,one?undefined:respondedAt]);
    assert.equal(detail.proposalId,linked);
    await heading.waitFor();
    const label=receipt==='deliver'?'View delivery evidence':'View public proposal';
    const anchor=report.locator('article > p a');
    assert.equal(await anchor.count(),linked?1:0);
    if (linked) {
      assert.equal(await anchor.innerText(),label);
      assert.equal(await anchor.getAttribute('target'),'_blank');
      const href=new URL((await anchor.getAttribute('href'))!,page.url());
      assert.equal(href.hostname,'127.0.0.1');
      assert.equal(href.origin,hub);
      assert.equal(href.href,hub+'/proposals/'+linked);
      assert.equal(href.pathname,'/proposals/'+linked);
      assert.equal(href.search+href.hash,'');
    }
    assert.equal(await report.locator('article > p').first().innerText(),
      [status.replaceAll('_',' '),...(linked?[label]:[]),state.replaceAll('_',' '),one?'1 priority credits':'3 priority credits'].join(' · '));
    assert.equal(await report.getByText('Support: '+responseMessage,{exact:true}).count(),one?0:1);
    assert.equal(page.url(),url);
    return path;
  }
  if (receipt!=='confirmed' && receipt!=='stale' && receipt!=='track' && receipt!=='dock') {
    const expired=receipt==='expire' || receipt==='end';
    const state=receipt==='reverse'?'funding_reversed':expired?'expired':'released';
    const status=expired||receipt==='reverse'?'clarification_needed':'closed';
    const c=detail.priorityCredits;
    assert.equal(detail.status,status);
    assert.deepEqual([c.id,c.state,c.activeCredits,c.credits,c.periodId,c.revision,c.proposalId],
      ['reservation-dns',state,0,3,'december-2026',expired?1:2,undefined]);
    if (expired) assert.equal(c.observedAt,'2027-01-01T00:00:00Z');
    await heading.waitFor();
    assert.equal(detail.proposalId,undefined);
    assert.equal(await report.locator('article > p a').count(),0);
    assert.equal(await report.locator('article > p').first().innerText(),status.replaceAll('_',' ')+' · '+state.replaceAll('_',' '));
    assert.equal(page.url(),url);
    return path;
  }
  assert.equal(detail.status,'clarification_needed','Returned status '+detail.status);
  if (receipt!=='stale')
    assert.deepEqual([detail.priorityCredits.state,detail.priorityCredits.activeCredits,detail.priorityCredits.revision],['reserved',3,1]);
  else assert.equal(detail.priorityCredits,undefined);
  await heading.waitFor();
  assert.equal(await report.locator('article > p').first().innerText(),receipt!=='stale'
    ? 'clarification needed · reserved · 3 priority credits':'clarification needed');
  assert.equal(page.url(),url);
  return path;
}

export async function toggleReservation(page:Page) {
  const panel=page.locator('[data-dock-app=feedback]');
  const frame=await (await panel.elementHandle())?.contentFrame();
  assert.ok(frame);
  const url=page.url();
  await page.locator('[data-feedback-close]').click();
  assert.ok(await panel.isHidden());
  const toggle=page.locator('[data-feedback-toggle]');
  assert.ok(await toggle.evaluate(el=>document.activeElement===el));
  await toggle.click();
  assert.ok(await panel.isVisible());
  assert.equal(await (await panel.elementHandle())?.contentFrame(),frame);
  assert.equal(page.url(),url);
  assert.equal(await frame.locator('[data-feedback-list] article > p').first().innerText(),
    'clarification needed · reserved · 3 priority credits');
}

// The hub runs on its own loopback listener in the web lane. In the design
// lane inspect() already removed the current origin. Bind the single link to
// its verified hub in both trees, leaving every other URL and field intact.
export function bindReviewLink(view:{aria:string;nodes:Record<string,{controls:string}>},origin:string) {
  bindHubDestination(view,origin,creditPath,'Open credit review');
}
export function bindProposalLink(view:Parameters<typeof bindReviewLink>[0],origin:string,event:string) {
  assert.ok(['convert','count','dockCount','link','merge','deliver'].includes(event));
  bindHubDestination(view,origin,event==='merge'?'/proposals/keep-dns-verification-status':'/proposals/guided-custom-domains',
    event==='deliver'?'View delivery evidence':'View public proposal');
}
function bindHubDestination(view:Parameters<typeof bindReviewLink>[0],origin:string,path:string,name:string) {
  const href=origin+path;
  const control=Object.values(view.nodes).filter(n=>n.controls.split(' ').includes('href='+href));
  assert.equal(control.length,1);
  const lines=view.aria.split('\n');
  const row=lines.findIndex(l=>l.trim()==='- /url: '+href);
  assert.ok(row>0 && lines[row-1]!.trim()==='- link "'+name+'":');
  assert.equal(lines.filter(l=>l.trim()==='- /url: '+href).length,1);
  const canonical='hub:'+path;
  lines[row]=lines[row]!.replace(href,canonical);
  view.aria=lines.join('\n');
  control[0]!.controls=control[0]!.controls.split(' ').map(token=>token==='href='+href?'href='+canonical:token).join(' ');
}
