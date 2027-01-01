import assert from 'node:assert/strict';
import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';
import {enroll,entry,workbenchEntries,workbenchMessage,type WorkbenchEntry} from '../../../fixtures/operations/enrollment.ts';
import {enrollmentStep,operator,type Phase} from '../../../viewer/catalog/enrollment.ts';
import {compare,inspect} from './inspect.ts';
import {settleLayout} from './ready.ts';

const configuration=operator+'/configuration';
const access=configuration+'?view=app-access';
const grant=(source:Phase)=>['invitation','create','verify','login','accept'].includes(source)
  ?'Pending acceptance':source==='projects'?'Active':'None';

export function enrollmentHistory(source:Phase,label:string) {
  const [,,,target,event]=enrollmentStep(source,label);
  return [operator,configuration,access,grant(source),entry(source),event?'POST '+event:'GET',entry(target),
    target==='projects'?'Active':grant(source)];
}

// Workbench belongs to the hosted application. Its local document is the
// external actor, never a second copy of the operator page. Verify the
// resulting staging grant through both independently rendered gateways.
export async function exerciseEnrollment(web:Page,nav:Page,prefix:string,app:Page,world:World,source:Phase,label:string) {
  const [,,,target,event]=enrollmentStep(source,label);
  const base=new URL(nav.url()).origin+prefix;
  const teams=structuredClone(world.teams);
  assert.equal(world.scenario,'enroll-'+source);
  assert.equal(app.url(),base+entry(source));
  const history:string[]=[];
  const receipts=[web,nav].map(()=>({requests:[] as number[],methods:[] as string[]}));

  async function operators(path:string,link?:string,expected?:string) {
    const trees=await Promise.all([web,nav].map(async(page,i)=>{
      const root=i?prefix:'';
      const start=new URL(page.url());
      if (link || expected) {
        const response=link?(await Promise.all([page.waitForNavigation({waitUntil:'load'}),
          page.getByRole('link',{name:link,exact:true}).filter({visible:true}).click()]))[0]:
          await page.reload({waitUntil:'load'});
        assert.ok(response);
        receipts[i]!.requests.push(response.status());
        receipts[i]!.methods.push(response.request().method());
        assert.equal(response.status(),200);
        assert.equal(response?.request().method(),'GET');
      }
      assert.equal(page.url(),start.origin+root+path);
      await page.mouse.move(0,0);
      await settleLayout(page);
      if (expected) {
        const grants=page.locator('.grant-list');
        assert.ok(await grants.isVisible(),'Missing operator grant list');
        const rows=grants.locator('li');
        assert.equal(await rows.count(),expected==='None'?0:1);
        if(expected!=='None') for(const name of ['reviewer@example.test','member',expected])
          assert.ok(await rows.getByText(name,{exact:true}).isVisible(),'Missing grant '+name);
      }
      return inspect(page,root);
    }));
    const diffs=compare(trees[0]!,trees[1]!);
    assert.equal(diffs.length,0,'Gateway mismatch '+JSON.stringify(diffs[0]));
    if(link||!expected) history.push(path);
    if(expected) history.push(expected);
  }
  await operators(operator);
  await operators(configuration,'Configuration');
  await operators(access,'App access',grant(source));
  const responses:{method:string;status:number;path:string;body:string|null}[]=[];
  app.on('response',r=>{
    const url=new URL(r.url());
    if(url.pathname.endsWith('/external/workbench')) responses.push({method:r.request().method(),status:r.status(),
      path:url.pathname.slice(prefix.length)+url.search,body:r.request().postData()});
  });
  const button=app.getByRole(event?'button':'link',{name:label,exact:true});
  assert.equal(await button.count(),1,'Workbench control '+label);
  const [arrival]=await Promise.all([app.waitForNavigation({waitUntil:'load'}),button.click()]);
  assert.equal(arrival?.status(),200);
  assert.equal(app.url(),base+entry(target));
  const post=event?[{method:'POST',status:303,path:entry(source),body:'action='+event}]:[];
  const get={method:'GET',status:200,path:entry(target),body:null};
  const issuer=['login','create','register','verify','email'].includes(source);
  assert.deepEqual(responses,[...post,...(issuer?[get]:[]),get]);
  assert.equal(await app.locator('[data-region=scope],[data-preview-error]').count(),0);
  if(event) assert.equal(enroll(world,event),target);
  assert.deepEqual(world.teams,teams);
  const needed={login:'#kc-login',register:'#kc-register-form',create:'#kc-register-form',verify:'main form button',
    email:'main form button',accept:'button[value=accept]',projects:'button[value=sign-out]',entry:'a[href$="enroll=login"]'};
  assert.ok(await app.locator(needed[target]).first().isVisible(),'Wrong Workbench phase');
  if(target==='verify'||target==='create'||target==='projects'||target==='accept')
    assert.match(await app.locator('main').innerText(),/reviewer@example\.test/);
  history.push(entry(source),event?'POST '+event:'GET',entry(target));
  await operators(access,undefined,target==='projects'?'Active':grant(source));
  assert.deepEqual(history,enrollmentHistory(source,label));
  const evidence=async(page:Page,i:number)=>({status:'reached',...receipts[i]!,
    heading:await page.locator('main h1').innerText(),path:page.url().slice(new URL(page.url()).origin.length+(i?prefix.length:0)),
    candidates:[] as string[]});
  return {web:await evidence(web,0),design:await evidence(nav,1),visited:history,differences:0,passed:true,examples:undefined,
    destinationAudit:undefined,handoff:{kind:'simulated-workbench',responses:responses.map(r=>r.status)}};
}


// The hosted app is a simulated third party. Compare the two genuine owner
// pages before leaving and on return, including the actual invitation write.
export async function receiveWorkbench(web:Page,nav:Page,prefix:string,w:World,kind:WorkbenchEntry) {
  const base=new URL(nav.url()).origin+prefix;
  const teams=structuredClone(w.teams);
  const invite=kind==='invitation';
  const path=access+(invite?'&invite=1':'');
  const pages=[web,nav];
  const history=[path];
  const source=await Promise.all(pages.map(async(page,i)=>{
    const root=i?prefix:'';
    assert.equal(page.url(),new URL(page.url()).origin+root+path);
    return inspect(page,root);
  }));
  assert.deepEqual(compare(source[0]!,source[1]!),[]);
  if (invite) {
    await Promise.all(pages.map(async page=>{
      const field=page.locator('main [name=address]');
      assert.equal(await field.inputValue(),'guest@studio.example');
      await field.fill('reviewer@example.test');
      const [arrival]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),
        page.getByRole('button',{name:'Send invitation',exact:true}).click()]);
      assert.equal(arrival?.status(),200);
      const previous=arrival!.request().redirectedFrom()!;
      assert.equal(previous.method(),'POST');
      assert.equal((await previous.response())?.status(),303);
      assert.equal(new URL(page.url()).search,'?view=app-access&invited=guest-1');
      assert.ok(await page.getByText('Invitation created',{exact:true}).isVisible());
    }));
    history.push('POST inviteAppUser');
  }
  const check=async(reload:boolean)=>{
    const trees=await Promise.all(pages.map(async(page,i)=>{
      if(reload) {
        const response=await page.reload({waitUntil:'load'});
        assert.equal(response?.request().method(),'GET');
        assert.equal(response?.status(),200);
      }
      await settleLayout(page);
      const grants=page.locator('.grant-list li');
      assert.equal(await grants.count(),invite?1:0);
      if(invite) for(const text of ['reviewer@example.test','member','Pending acceptance'])
        assert.ok(await grants.getByText(text,{exact:true}).isVisible(),text);
      return inspect(page,i?prefix:'');
    }));
    assert.deepEqual(compare(trees[0]!,trees[1]!),[]);
  };
  await check(false);
  const app=await nav.context().newPage();
  const statuses:number[]=[];
  try {
    const mail=await app.goto(base+'/fixtures/workbench-mail/'+kind);
    assert.equal(mail?.status(),200);
    const message=workbenchMessage(w,kind,'');
    assert.equal(message.status,200);
    assert.ok(await app.getByText('To reviewer@example.test',{exact:true}).isVisible());
    const link=app.getByRole('link',{name:workbenchEntries[kind].label,exact:true});
    const first=entry(kind==='denied'?'entry':kind);
    assert.equal(await link.evaluate(a=>(a as HTMLAnchorElement).href),base+first);
    assert.ok((await message.text()).includes('href="'+first+'"'));
    app.on('response',r=>{if(new URL(r.url()).pathname.endsWith('/external/workbench')) statuses.push(r.status())});
    async function follow(button:ReturnType<Page['locator']>,to:string) {
      const [result]=await Promise.all([app.waitForNavigation({waitUntil:'load'}),button.click()]);
      assert.equal(result?.status(),200);
      assert.equal(app.url(),base+to);
      assert.equal(await app.locator('[data-region=scope],[data-preview-error]').count(),0);
      history.push(to);
    }
    await follow(link,first);
    if(kind==='denied') {
      assert.ok(await app.getByText('Access is by invitation only.',{exact:true}).isVisible());
      await follow(app.getByRole('link',{name:'Sign in',exact:true}),entry('login'));
      const posted=app.waitForRequest(r=>r.method()==='POST' && r.url()===base+entry('login'));
      await follow(app.locator('#kc-login'),entry('denied'));
      assert.equal((await posted).postData(),'action=login');
      assert.equal(enroll(w,'login'),'denied');
      assert.equal(await app.getByRole('heading',{name:'Invitation required',exact:true}).count(),1);
      assert.match(await app.getByRole('alert').innerText(),/no invitation/);
    } else {
      const next=invite?'create':'register';
      const label=invite?'Create invited account':'Create Workbench account';
      assert.ok(await app.getByRole('link',{name:label,exact:true}).isVisible());
      assert.ok(await app.locator('a[href$="enroll='+next+'"]').isVisible());
    }
    assert.deepEqual(statuses,kind==='denied'?[200,200,303,200,200]:[200]);
    await check(true);
    assert.deepEqual(w.teams,teams);
    const evidence=async(page:Page,i:number)=>({status:'reached',heading:await page.locator('main h1').innerText(),path:page.url().slice(new URL(page.url()).origin.length+(i?prefix.length:0)),
      methods:invite?['POST','GET','GET']:['GET'],requests:invite?[303,200,200]:[200],candidates:[] as string[]});
    return {web:await evidence(web,0),design:await evidence(nav,1),visited:history,differences:0,passed:true,examples:undefined,
      destinationAudit:undefined,handoff:{kind:'workbench-entry',responses:statuses}};
  } finally {await app.close()}
}
