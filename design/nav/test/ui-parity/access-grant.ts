import assert from 'node:assert/strict';
import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';

const base='/dashboard/teams/product-engineering/settings?agent=';
type Visit='audit'|'prepare'|'issue';
export async function accessGrant(page:Page,prefix:string,w:World,grantVisit:Visit) {
  const url=new URL(page.url());
  const start=base+(grantVisit==='issue'?'issue':'access');
  assert.equal(url.pathname+url.search,prefix+start);
  assert.equal(w.installation.id,'studio');
  assert.equal(w.session.installationId,'studio');
  assert.ok(w.teams.some(t=>t.id==='product-engineering' && t.role==='owner'));
  const [grant]=w.admin.grants;
  assert.equal(w.admin.grants.length,1);
  assert.ok(grant && grant.state==='active' && grant.id==='gr-061' && grant.scope.teamId==='product-engineering' &&
    grant.scope.installationId==='studio' && grant.scope.appId==='product-engineering-studio-web' &&
    grant.scope.environment==='staging' && grant.authentication==='api_key');
  const main=page.locator('main');
  const name='Create API key';
  const path=grantVisit==='prepare'?base+'issue&grant=gr-061':start;
  if (grantVisit==='audit') {
    const details=main.locator('article details');
    assert.equal(await details.evaluate(el=>el.hasAttribute('open')),false);
    await details.locator('summary').filter({hasText:/^Audit record$/}).click();
    assert.ok(await details.getByText('Grant gr-061 · api_key · product-engineering',{exact:true}).isVisible());
    assert.equal(page.url(),url.href);
    return {status:'ambiguous destination',path,grantVisit,methods:[],requests:[]};
  }
  if (grantVisit==='prepare') {
    const link=main.getByRole('link',{name,exact:true});
    assert.equal(await link.getAttribute('href'),path);
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click()]);
    assert.equal(response?.status(),200);
    assert.equal(response?.request().method(),'GET');
    assert.equal(response?.request().redirectedFrom(),null);
    assert.equal(page.url(),url.origin+prefix+path);
  }
  assert.equal(await main.locator('input[name=grant]').inputValue(),'gr-061');
  assert.equal(await main.getByLabel('Key name').inputValue(),'Staging review');
  assert.equal(await main.getByLabel('Audience').inputValue(),'mcp');
  assert.equal(await main.locator('#new-key').count(),0);
  const button=main.getByRole('button',{name,exact:true});
  assert.ok(await button.isVisible());
  if (grantVisit==='issue') {
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),button.click()]);
    assert.equal(response?.status(),200);
    assert.equal(response?.request().method(),'POST');
    assert.equal(response?.request().redirectedFrom(),null);
    assert.equal(response?.headers()['cache-control'],'private, no-store');
    assert.equal(page.url(),url.href);
    assert.ok(await main.getByRole('heading',{name:'Copy your API key',exact:true}).isVisible());
    assert.ok(/^design-only-credential-key-\d+$/.test(await main.locator('#new-key').innerText()));
    assert.ok(await main.getByRole('button',{name:'Copy API key',exact:true}).isVisible());
    assert.equal(await main.getByRole('link',{name:'Done',exact:true}).getAttribute('href'),base+'access');
  }
  return {status:'ambiguous destination',path,grantVisit,methods:[grantVisit==='prepare'?'GET':'POST'],requests:[200]};
}
