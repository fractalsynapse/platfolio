import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import type { Page, Response } from '@playwright/test';
import { dockEntries, type DockEntry, dockSteps, type DockStep } from '../../../viewer/catalog/dock.ts';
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
    if (key==='compose' || key==='mine') {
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
