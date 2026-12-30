import assert from 'node:assert/strict';
import type { Page, Response } from '@playwright/test';
import { dockSteps, type DockStep } from '../../../viewer/catalog/dock.ts';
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
  const existing=source==='report-files'||source==='report-dock-attachment';
  const masked=source==='report-redacted'||source==='report-dock-attachment';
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
