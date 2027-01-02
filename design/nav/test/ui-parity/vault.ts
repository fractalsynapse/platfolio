import { createPublicKey, publicEncrypt } from 'node:crypto';
import type { Page, Locator } from '@playwright/test';
import { makeVaultOwnerKey, verifyVaultOwnerKeyPair } from '../../../../packages/workspaces/src/recovery-crypto.ts';
import { registerRecovery } from '../../../fixtures/operations/railway-review.ts';
import type { World } from '../../../fixtures/entities/world.ts';

type Step='initialize'|'unlock';
async function download(page:Page,first:boolean) {
  const name=first?'Download owner key':'Download recovery file';
  const [file]=await Promise.all([
    page.waitForEvent('download',{timeout:15000}),
    page.getByText(name,{exact:true}).click({timeout:3000}),
  ]);
  try {
    if (file.suggestedFilename()!==(first?'platfolio-vault-owner-key.json':'platfolio-vault-recovery.json'))
      throw Error('Wrong vault download');
    const chunks:Buffer[]=[];
    for await(const part of await file.createReadStream()) chunks.push(Buffer.from(part));
    const bytes=Buffer.concat(chunks);
    if (!bytes.length || bytes.length>16384) throw Error('Invalid vault download size');
    return bytes;
  } finally {
    await file.delete();
  }
}

export async function prepareVault(web:Page,nav:Page,step:Step,world:World) {
  const first=step==='initialize';
  const installationId=world.installation.id;
  if (world.installation.role!=='spoke' || world.owner?.setup.vault!==(first?'uninitialized':'sealed'))
    throw Error('Unexpected setup context');
  // All keys are disposable, local to this action. Never write values to evidence.
  const local={installationId,publicKey:'example-public',privateKey:'example-private'};
  const owner=first?JSON.parse((await download(web,true)).toString()):{installationId,...await makeVaultOwnerKey()};
  if (owner.installationId!==installationId) throw Error('Wrong owner key scope');
  await verifyVaultOwnerKeyPair(owner.publicKey,owner.privateKey);
  const key=createPublicKey({key:Buffer.from(owner.publicKey,'base64'),format:'der',type:'spki'});
  const recovery=publicEncrypt({key,oaepHash:'sha256'},Buffer.from('synthetic-local-recovery')).toString('base64');
  registerRecovery(world,owner.publicKey,recovery);
  if(first) {
    const example=JSON.parse((await download(nav,true)).toString());
    if (example.installationId!==installationId || example.publicKey!==local.publicKey ||
        example.privateKey!==local.privateKey) throw Error('Unexpected offline owner file');
  }
  for (const page of [web,nav]) {
    const submit=page.getByRole('button',{name:first?'Initialize vault':'Verify secret storage',exact:true});
    if (!await submit.isDisabled()) throw Error('Expected a required acknowledgement');
    if (!first) {
      const buffer=await download(page,false);
      if (JSON.parse(buffer.toString()).encryptedRecovery!==(page===web?recovery:'example-recovery'))
        throw Error('Mismatched recovery download');
      await page.getByLabel('Saved owner key').setInputFiles({name:'owner.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify(page===web?owner:local))});
      await page.locator('input[type=file]').last().setInputFiles({name:'recovery.json',mimeType:'application/json',buffer});
    }
    await page.getByLabel(first?'I saved the owner key':'I saved both').check({timeout:3000});
    if (!await submit.isEnabled()) throw Error('Setup action unavailable');
  }
}

export async function submitVault(page:Page,control:Locator,step:Step) {
  const source=page.url();
  // The island leaves the document immediately after parsing the receipt.
  // Capture the one original response before Chromium releases its body.
  let progress:unknown;
  await page.route(source,async route=>{
    if (route.request().method()!=='POST') return route.fallback();
    const response=await route.fetch({maxRedirects:0,maxRetries:0});
    if (response.status()===202) progress=(await response.json()).progress;
    await route.fulfill({response});
  },{times:1});
  const [reply]=await Promise.all([
    page.waitForResponse(r=>r.url()===source && r.request().method()==='POST',{timeout:10000}),
    page.waitForNavigation({waitUntil:'load',timeout:12000}),
    control.click({timeout:3000}),
  ]);
  if (reply.status()!==202 || progress!=='/dashboard/operations/'+step+'-vault-1?from=setup')
    throw Error('Missing vault submission receipt');
}
