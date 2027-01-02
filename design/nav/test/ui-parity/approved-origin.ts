import assert from 'node:assert/strict';
import type {Page,Response} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';

export const projectPath='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains';
export const projectEntry='dashboard-teams-fractalsynapse-apps-workbench-environments-staging-domains-feedback-draft-79fffe72';
export const projectNotice='/fixtures/approved-project';
export function sessionResponse(r:Response) {
  return new URL(r.url()).pathname.endsWith('/embed/support/platfolio/transport') &&
    r.request().method()==='POST' && r.request().postDataJSON().action==='session';
}

export function verifyProject(blocked:World,approved:World) {
  assert.equal(blocked.mode,'rejected');
  assert.equal(approved.scenario,'domains-before');
  assert.notEqual(approved.installation.origin,blocked.installation.origin);
  for (const w of [blocked,approved]) {
    assert.equal(w.session?.subjectId,blocked.session.subjectId);
    assert.equal(w.session.verifiedPrimaryEmail,'adrian@studio.example');
    assert.equal(w.session.installationId,w.installation.id);
    assert.equal(w.installation.role,'spoke');
    assert.ok(w.teams.some(t=>t.slug==='product-engineering' && ['owner','member'].includes(t.role)));
  }
}

export async function openApproved(page:Page,base:string,refused:Promise<Response>) {
  const rejected=await refused;
  assert.equal(rejected.status(),403);
  const source=new URL(page.url());
  assert.notEqual(source.origin,new URL(base).origin);
  const denied=page.frameLocator('[data-dock-app=feedback]');
  const check=async()=>{
    assert.equal(await denied.getByRole('alert').innerText(),
      'Feedback is unavailable on this site. Open the project from an approved address to try again.');
    assert.equal(await denied.locator('form').isVisible(),false);
    assert.equal(await denied.locator('nav').isVisible(),false);
  };
  await check();
  const target=base+projectPath;
  const inbox=await page.context().newPage();
  const url=source.origin+projectNotice;
  await inbox.route(url,route=>route.fulfill({contentType:'text/html',body:
    '<main><h1>Product Engineering</h1><p>To adrian@studio.example</p><a href="'+target+'">Open Studio Workbench Domains</a></main>'}));
  await inbox.goto(url);
  const link=inbox.getByRole('link',{name:'Open Studio Workbench Domains',exact:true});
  assert.equal(await link.getAttribute('href'),target);
  await link.click({timeout:4000});
  await inbox.waitForLoadState('load');
  assert.equal(inbox.url(),target);
  const [session]=await Promise.all([
    inbox.waitForResponse(sessionResponse,{timeout:5000}),
    inbox.getByRole('button',{name:'Feedback',exact:true}).click({timeout:4000}),
  ]);
  assert.equal(session.status(),200);
  const fresh=session.request().postDataJSON();
  assert.equal(fresh.origin,new URL(base).origin);
  assert.notEqual(fresh.frameNonce,rejected.request().postDataJSON().frameNonce);
  const frame=inbox.frameLocator('[data-dock-app=feedback]');
  await frame.locator('[data-feedback-submit] button[type=submit]:enabled').waitFor({timeout:4000});
  assert.equal(await frame.locator('textarea').inputValue(),'');
  assert.equal(await frame.getByRole('button',{name:'My feedback'}).isVisible(),true);
  await check();
  return inbox;
}
