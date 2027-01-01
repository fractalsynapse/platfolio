import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import type { Page, Response } from '@playwright/test';
import { type DockCondition, creditDrafts, type CreditDraft, dockEntries, type DockEntry, dockSteps, type DockStep } from '../../../viewer/catalog/dock.ts';
import { attachScreenshot, feedbackReady } from './ready.ts';

const message='DNS verification status disappears after I reopen Domains';
const filename='domain-details.txt';
const contents='CNAME preview.studio.example';

export async function exerciseDock(page:Page,source:DockStep) {
  const [, ,target,name]=dockSteps[source];
  const url=page.url();
  const heading=await page.locator('main h1').innerText();
  const widget=page.frameLocator('[data-dock-app=feedback]');
  const text=widget.locator('textarea');
  const files=widget.getByLabel('Files',{exact:true});
  const shot=widget.locator('[data-feedback-screenshot]');
  const capture=page.locator('[data-capture-host]');
  const canvas=page.locator('[data-capture-preview] canvas');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const fileData=()=>files.evaluate(async el=>Promise.all(Array.from((el as HTMLInputElement).files!,async f=>[f.name,f.type,await f.text()])));
  const attached=[[filename,'text/plain',contents]];
  const existing=source==='report-files'||source==='report-upload-retry'||source==='report-dock-attachment';
  const masked=source==='report-redacted'||source==='report-dock-attachment';
  if (source==='feedback') {
    await feedbackReady(page,source);
    const tab=(name:string)=>widget.getByRole('button',{name,exact:true});
    const list=widget.locator('[data-feedback-list]');
    assert.equal(await text.inputValue(),'');
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/embed/support/platfolio/transport')),
      tab(name).click(),
    ]);
    assert.equal(response.request().postDataJSON().action,'list');
    assert.deepEqual((await response.json()).items,[]);
    await list.getByText('No feedback yet.',{exact:true}).waitFor();
    assert.equal(await tab(name).getAttribute('aria-pressed'),'true');
    assert.equal(await text.isVisible(),false);
    await tab('Submit').click();
    await feedbackReady(page,target);
    assert.equal(await tab('Submit').getAttribute('aria-pressed'),'true');
    assert.equal(await list.isVisible(),false);
    assert.equal(await text.inputValue(),'');
    assert.deepEqual(await fileData(),[]);
    assert.equal(await shot.isVisible(),false);
    assert.equal(page.url(),url);
    assert.equal(await page.locator('main h1').innerText(),heading);
    return {source,target,name,requests:[response.status()],screenshot:false,files:[]};
  }
  if(name==='Feedback'){
    const toggle=button(name);
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();
    await feedbackReady(page,target);
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.equal(await text.inputValue(),'');
    assert.deepEqual(await fileData(),[]);
    assert.equal(await shot.isVisible(),false);
    assert.equal(page.url(),url);
    assert.equal(await page.locator('main h1').innerText(),heading);
    return {source,target,name,requests:[],screenshot:false,files:[]};
  }
  await feedbackReady(page,source);
  if (source==='report-attachments') {
    const report=widget.locator('[data-feedback-list]');
    const open=report.getByRole('button',{name,exact:true});
    await open.waitFor({state:'visible'});
    const before=await report.innerText();
    assert.ok(before.includes(message) && before.includes('Download dns-check.txt'));
    const [download,response]=await Promise.all([
      page.waitForEvent('download',{timeout:5000}),
      page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/embed/support/platfolio/transport'),{timeout:5000}),
      open.click(),
    ]);
    const data=response.request().postDataJSON();
    assert.equal(data.action,'attachment');
    assert.equal(data.payload,'00000000-0000-4000-8000-000000000048');
    assert.equal(data.id,url.includes('/preview/')?'pf-1047':'00000000-0000-4000-8000-000000001047');
    assert.equal(response.status(),200);
    assert.equal(download.suggestedFilename(),'dns-check.png');
    const digest=createHash('sha256').update(await readFile(await download.path())).digest('hex');
    assert.equal(digest,'60196295b74f8b0288bd296810d7126c4f1ceb00be7355c868aefd7f3738f37a');
    await download.delete();
    assert.equal(await report.innerText(),before);
    assert.equal(await canvas.isVisible(),false);
    assert.equal(await shot.isVisible(),false);
    assert.equal(page.url(),url);
    assert.equal(await page.locator('main h1').innerText(),heading);
    return {source,target,name,requests:[response.status()],screenshot:false,files:[],digest};
  }
  assert.deepEqual(await fileData(),existing?attached:[]);
  assert.equal(await shot.isVisible(),masked);
  if(source==='report-form'||source==='feedback-submit') {
    assert.equal(await text.inputValue(),'');
    await text.fill(message);
  }
  assert.equal(await text.inputValue(),message);
  const requests:Response[]=[];
  page.on('response',res=>{
    if(new URL(res.url()).pathname.endsWith('/embed/support/platfolio/transport')) requests.push(res);
  });
  if(target==='report-sent'){
    await widget.getByRole('button',{name,exact:true}).click();
    await feedbackReady(page,target);
    assert.equal(await text.inputValue(),'');
    assert.deepEqual(await fileData(),[]);
    assert.equal(requests.length,existing?2:1);
    for(const response of requests){
      assert.equal(response.request().method(),'POST');
      assert.equal(response.status(),200);
    }
    const submit=requests.at(-1)!;
    const data=submit.request().postDataJSON();
    assert.equal(data.action,'submit');
    assert.equal(data.payload.message,message);
    assert.equal(data.payload.kind,'issue');
    assert.match(data.id,/^[a-f0-9-]{36}$/);
    if(existing) assert.ok(new URL(requests[0]!.url()).searchParams.has('upload'));
    assert.deepEqual(data.payload.attachmentIds,existing?[(await requests[0]!.json()).id]:[]);
  } else {
    if(masked||source==='report-metadata'){
      assert.ok(await page.evaluate(()=>Object.hasOwn(navigator,'mediaDevices') &&
        (navigator.mediaDevices as MediaDevices & {synthetic?:boolean}).synthetic));
      await button('Capture page').click();
      await canvas.waitFor();
    }
    if(name==='Attach screenshot') await attachScreenshot(page);
    if(target==='report-files'){
      if(name==='Files') assert.ok(await capture.isDisabled());
      await files.setInputFiles({name:filename,mimeType:'text/plain',buffer:Buffer.from(contents)});
      if(name==='Files') assert.ok(await capture.isDisabled());
    } else if(name!=='Capture page'){
      const pixels=()=>canvas.evaluate(el=>(el as HTMLCanvasElement).toDataURL());
      const before=await pixels();
      assert.ok(before.startsWith('data:image/png;base64,'));
      const zoom=button(name);
      assert.equal(await zoom.getAttribute('aria-pressed'),String(source==='report-expand'));
      await zoom.click();
      assert.equal(await pixels(),before);
    }
    await feedbackReady(page,target);
    assert.equal(await text.inputValue(),message);
    assert.deepEqual(await fileData(),existing||target==='report-files'?attached:[]);
    assert.equal(await shot.isVisible(),masked||name==='Attach screenshot');
    assert.equal(requests.length,0);
  }
  assert.equal(page.url(),url);
  assert.equal(await page.locator('main h1').innerText(),heading);
  return {source,target,name,requests:requests.map(r=>r.status()),screenshot:await shot.isVisible(),files:await fileData()};
}

export async function enterDock(page:Page,key:DockEntry,prefix:string) {
  const [source,target,,name]=dockEntries[key];
  const url=page.url();
  const heading=await page.locator('main h1').innerText();
  const widget=page.frameLocator('[data-dock-app=feedback]');
  const text=widget.locator('textarea');
  const list=widget.locator('[data-feedback-list]');
  const shot=widget.locator('[data-feedback-screenshot]');
  const files=widget.getByLabel('Files',{exact:true});
  const preview=page.locator('[data-capture-preview]');
  const tab=widget.getByRole('button',{name,exact:true});
  const requests:Response[]=[];
  const record=(r:Response)=>{
    if (new URL(r.url()).pathname.endsWith('/embed/support/platfolio/transport')) requests.push(r);
  };
  const reports:string[]=[];
  const checkList=async()=>{
    const rows=list.locator('article');
    const items=[
      ['pf-1047',message,'clarification needed'],
      ['pf-1040','Show the exact DNS records to copy','proposed'],
      ['pf-1024','Show the applied version in Deployments','delivered'],
    ] as const;
    assert.equal(await rows.count(),items.length);
    for (const [i,[id,subject,status]] of items.entries()){
      assert.ok(await rows.nth(i).getByRole('button',{name:subject,exact:true}).isVisible());
      assert.equal(await rows.nth(i).locator('p').innerText(),status);
      reports.push(id);
    }
  };
  const checkFiles=async()=>assert.deepEqual(await files.evaluate(async el=>
    Promise.all(Array.from((el as HTMLInputElement).files!,async f=>[f.name,f.type,await f.text()]))),
    key==='together'?[[filename,'text/plain',contents]]:[]);
  await feedbackReady(page,source);
  assert.equal(await shot.isVisible(),false);
  assert.equal(await preview.isVisible(),key==='redact');
  await checkFiles();
  page.on('response',record);
  try {
    if (key==='evidence') {
      await checkList();
      await list.getByRole('button',{name,exact:true}).click();
      await feedbackReady(page,target);
      const record=prefix?'pf-1047':'00000000-0000-4000-8000-000000001047';
      for (const file of ['dns-check.txt','dns-check.png'])
        assert.ok(await list.getByRole('button',{name:'Download '+file,exact:true}).isVisible());
      assert.deepEqual(requests.map(r=>r.request().postDataJSON().action).sort(),['detail','messages']);
      for (const response of requests) {
        const request=response.request().postDataJSON();
        assert.equal(request.id,record);
        if (request.action==='detail') {
          const detail=await response.json();
          assert.equal(detail.id,record);
          assert.equal(detail.message,message);
          assert.equal(detail.status,'clarification_needed');
          assert.deepEqual(detail.attachments.map((file:{id:string,name:string})=>[file.id,file.name]),[
            ['00000000-0000-4000-8000-000000000047','dns-check.txt'],
            ['00000000-0000-4000-8000-000000000048','dns-check.png']]);
          assert.equal(detail.attachments[1].screenshotRedacted,true);
        }
      }
    } else if (key==='compose' || key==='mine') {
      if (key==='compose') await checkList();
      assert.equal(await text.inputValue(),'');
      assert.equal(await tab.getAttribute('aria-pressed'),'false');
      await tab.click();
      await feedbackReady(page,target);
      assert.equal(await tab.getAttribute('aria-pressed'),'true');
      assert.equal(await list.isVisible(),key==='mine');
      assert.equal(await text.isVisible(),key==='compose');
      assert.equal(await text.inputValue(),'');
      if (key==='mine') {
        await checkList();
        assert.equal(requests.length,1);
        assert.equal(requests[0]!.request().postDataJSON().action,'list');
        const body=await requests[0]!.json();
        assert.deepEqual(body.items.map((r:{id:string})=>r.id),prefix?reports:
          reports.map(id=>"00000000-0000-4000-8000-00000000"+id.slice(3)));
      }
    } else {
      if (key==='capture') {
        assert.equal(await text.inputValue(),'');
        await text.fill(message);
        await text.blur();
      }
      assert.equal(await text.inputValue(),message);
      if (key!=='redact') {
        assert.ok(await page.evaluate(()=>Object.hasOwn(navigator,'mediaDevices') &&
          (navigator.mediaDevices as MediaDevices & {synthetic?:boolean}).synthetic));
        await page.getByRole('button',{name,exact:true}).click();
        await feedbackReady(page,'report-dock-preview');
      }
      assert.ok(await preview.isVisible());
      assert.ok(await page.getByRole('button',{name:'Attach screenshot',exact:true}).isEnabled());
      if (key!=='capture') {
        await attachScreenshot(page);
        assert.ok(await shot.getByRole('button',{name:'Remove screenshot',exact:true}).isVisible());
      }
      await feedbackReady(page,target);
      assert.equal(await text.inputValue(),message);
    }
    await checkFiles();
    assert.equal(page.url(),url);
    assert.equal(await page.locator('main h1').innerText(),heading);
    return {source,target,name,requests:requests.map(r=>r.status()),reports,
      attached:await shot.isVisible(),file:await files.evaluate(el=>(el as HTMLInputElement).files!.length===1),
      preview:await preview.isVisible()};
  } finally {
    page.off('response',record);
  }
}

const reportTraffic=new WeakMap<Page,Response[]>();
export function observeDraft(page:Page) {
  const events:Response[]=[];
  reportTraffic.set(page,events);
  page.on('response',res=>{
    if (new URL(res.url()).pathname.endsWith('/embed/support/platfolio/transport') &&
        res.request().method()==='POST') events.push(res);
  });
}

export async function editCreditDraft(page:Page,key:CreditDraft,prefix:string) {
  const [source,target,,before,amount]=creditDrafts[key];
  const record=prefix?'pf-1047':'00000000-0000-4000-8000-000000001047';
  const url=page.url();
  const widget=page.frameLocator('[data-dock-app=feedback]');
  const list=widget.locator('[data-feedback-list]');
  const field=list.getByRole('spinbutton');
  const link=list.getByRole('link',{name:'Open credit review',exact:true});
  const events=reportTraffic.get(page)!;
  const action=(res:Response)=>res.request().postDataJSON().action as string;
  await feedbackReady(page,source);
  const offset=events.length;
  if (key==='received') {
    const submits=events.filter(r=>action(r)==='submit');
    assert.equal(submits.length,1);
    const submitted=submits[0]!;
    assert.equal(submitted.status(),200);
    assert.equal(submitted.request().postDataJSON().payload.message,message);
    await widget.getByRole('button',{name:'My feedback',exact:true}).click();
    const row=list.locator('article').filter({hasText:message});
    assert.equal(await row.locator('p').innerText(),'received');
    await row.getByRole('button',{name:message,exact:true}).click();
  }
  await list.getByRole('heading',{name:message,exact:true}).waitFor();
  const reads=events.filter(r=>action(r)==='detail');
  assert.equal(reads.length,1);
  const detail=await reads[0]!.json();
  assert.equal(detail.id,record);
  assert.equal(detail.status,'received');
  assert.equal(detail.kind,'issue');
  assert.equal(detail.message,message);
  assert.equal(detail.priorityCredits,undefined);
  assert.equal(detail.proposalId,undefined);
  for (const r of events) {
    assert.equal(r.status(),200);
    const op=action(r);
    assert.ok(['session','list','detail','messages'].includes(op) || (op==='submit' && key==='received'),op);
    if (op==='detail'||op==='messages') assert.equal(r.request().postDataJSON().id,record);
    if (op==='messages') assert.deepEqual((await r.json()).items,[]);
    if (op==='list') {
      const items=(await r.json()).items.filter((x:{message:string})=>x.message===message);
      assert.equal(items.length,1);
      assert.equal(items[0].id,record);
    }
  }
  assert.equal(await list.locator('article > p').first().innerText(),'received');
  assert.equal(await field.inputValue(),String(before||1));
  assert.equal(await link.count(),0);
  if (before) {
    await field.fill(String(amount));
    assert.ok(await field.evaluate(el=>el===document.activeElement));
  }
  assert.equal(await field.inputValue(),String(amount));
  assert.ok(await list.getByRole('button',{name:'Review priority credits',exact:true}).isEnabled());
  assert.equal(page.url(),url);
  return {source,target,before,amount:Number(await field.inputValue()),record:detail.id as string,
    state:detail.status as string,pending:await link.isVisible(),requests:events.slice(offset).map(action).sort()};
}

export async function exerciseCondition(page:Page,key:DockCondition) {
  const target='report-'+key;
  const url=page.url();
  const heading=await page.locator('main h1').innerText();
  const toggle=page.getByRole('button',{name:'Feedback',exact:true});
  const widget=page.frameLocator('[data-dock-app=feedback]');
  const text=widget.locator('textarea');
  const status=widget.locator('[data-feedback-status]');
  const send=widget.getByRole('button',{name:'Send feedback',exact:true});
  const files=widget.getByLabel('Files',{exact:true});
  const attachment=key==='upload-retry';
  const verifyFiles=async()=>assert.deepEqual(await files.evaluate(async el=>
    Promise.all(Array.from((el as HTMLInputElement).files!,async f=>[f.name,f.type,await f.text()]))),
    attachment?[[filename,'text/plain',contents]]:[]);
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  observeDraft(page);
  await toggle.click();
  await feedbackReady(page,key==='rejected'?target:'report-dock');
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  if (key==='rejected') {
    assert.equal(await status.innerText(),'Feedback is unavailable on this site. Open the project from an approved address to try again.');
    for (const selector of ['form','nav']) assert.equal(await widget.locator(selector).getAttribute('hidden'),'');
  } else {
    assert.equal(await text.inputValue(),'');
    await text.fill(message);
    await text.blur();
    if (attachment) await files.setInputFiles({name:filename,mimeType:'text/plain',buffer:Buffer.from(contents)});
    await verifyFiles();
    if (key==='failed' || attachment) await send.click();
    await feedbackReady(page,target);
    if (key==='unsupported' || key==='unavailable') {
      assert.equal(await page.locator('[data-capture-host]').isDisabled(),true);
      assert.equal(await page.locator('[data-feedback-dock] [role=status]').innerText(),key==='unsupported'?
        'This browser cannot capture the page. Attach a file or continue with text.':
        'Capture is unavailable. Attach a file or continue with text.');
    } else assert.equal(await status.innerText(),key==='metadata'?'Page · Domains · Studio Workbench · Staging':
      'Feedback could not be sent. Your draft is still here. Retry or remove an attachment.');
    assert.equal(await send.isEnabled(),true);
    assert.equal(await text.inputValue(),message);
    await verifyFiles();
  }
  const requests=reportTraffic.get(page)!.map(r=>{
    const op=new URL(r.url()).search==='?upload'?'upload':r.request().postDataJSON().action;
    if (op==='submit') assert.equal(r.request().postDataJSON().payload.message,message);
    return op+':'+r.status();
  });
  assert.deepEqual(requests,key==='rejected'?['session:403']:['session:200',
    ...(key==='failed'?['submit:503']:attachment?['upload:503']:[])]);
  assert.equal(await widget.locator('[data-feedback-screenshot]').isVisible(),false);
  assert.equal(page.url(),url);
  assert.equal(await page.locator('main h1').innerText(),heading);
  return {target,requests,draft:key!=='rejected',attachment,screenshot:false};
}

export async function requestReview(page:Page,key:'click'|'enter'|'stale',prefix:string,hub:string) {
  const record=prefix?'pf-1047':'00000000-0000-4000-8000-000000001047';
  const url=page.url();
  const widget=page.frameLocator('[data-dock-app=feedback]');
  const list=widget.locator('[data-feedback-list]');
  const field=list.getByRole('spinbutton');
  const link=list.getByRole('link',{name:'Open credit review',exact:true});
  const button=list.getByRole('button',{name:'Review priority credits',exact:true});
  const events=reportTraffic.get(page)!;
  const action=(res:Response)=>res.request().postDataJSON().action as string;
  await list.getByRole('heading',{name:message,exact:true}).waitFor();
  const reads=events.filter(r=>action(r)==='detail');
  assert.equal(reads.length,1);
  const report=await reads[0]!.json();
  assert.equal(report.id,record);
  assert.equal(report.status,key==='stale'?'clarification_needed':'received');
  if (key==='stale') {
    assert.equal(await field.inputValue(),'1');
    assert.ok(await list.getByRole('button',{name:'Send reply',exact:true}).isVisible());
    await field.fill('3');
  }
  assert.equal(report.priorityCredits,undefined);
  assert.equal(await field.inputValue(),'3');
  assert.equal(await link.count(),0);
  assert.equal(await widget.locator('[data-feedback-widget]').getAttribute('data-hub-origin'),hub);
  const pages=page.context().pages();
  if (key==='click') await button.click();
  else await field.press('Enter');
  await link.waitFor();
  const writes=events.filter(r=>!['session','list','detail','messages'].includes(action(r)));
  assert.equal(writes.length,1);
  const response=writes[0]!;
  const request=response.request().postDataJSON();
  assert.equal(request.id,record);
  assert.equal(request.action,'priority');
  assert.equal(request.payload.credits,3);
  assert.match(request.payload.requestId,/^[0-9a-f-]{36}$/);
  assert.equal(response.status(),200);
  const path='/priority-credits/feedback/review-dns';
  assert.equal((await response.json()).href,hub+path);
  assert.equal(await link.getAttribute('href'),hub+path);
  assert.equal(await link.getAttribute('target'),'_blank');
  assert.equal(await field.inputValue(),'3');
  assert.equal(await list.locator('article > p').first().innerText(),key==='stale'?'clarification needed':'received');
  assert.equal(page.url(),url);
  assert.deepEqual(page.context().pages(),pages);
  return {key,record,amount:request.payload.credits as number,path,status:response.status(),opened:false};
}
