import {loginFailure} from '../../fixtures/scenarios/identity.ts';
import {invitationMail} from '../../fixtures/runtime/invitation-mail.ts';
import {world} from '../../fixtures/entities/world.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {deliverVerification,readVerification,verificationCookie,deliverReset,readReset,advanceReset} from '../../fixtures/runtime/identity-mail.ts';

test('a verification email stays in the issuing session and expires when used',async()=>{
  const box={};
  const inbox='/fixtures/mail';
  const open=()=>readVerification(box,inbox+'/verify','/preview/local',verificationCookie);
  assert.equal(open()?.status,410);
  deliverVerification(box);
  assert.equal(readVerification({},inbox,'','')?.status,410);
  assert.match(await readVerification(box,inbox,'/preview/local',verificationCookie)!.text(),/href="\/preview\/local\/fixtures\/mail\/verify"/);
  const result=open();
  assert.equal(result?.status,303);
  assert.equal(result?.headers.get('location'),'/preview/local/identity/action-result?step=verified');
  assert.equal(open()?.status,410);
});

test('verification outside the issuer session requires a fresh sign-in',()=>{
  const box={};
  deliverVerification(box);
  assert.equal(readVerification(box,'/fixtures/mail/verify','','')?.headers.get('location'),'/identity/action-result?step=separate');
  assert.equal(readVerification(box,'/fixtures/mail/verify','',verificationCookie)?.status,410);
});

test('a reset link expires at the simulated deadline and cannot be replayed',()=>{
  const box={};
  const open=()=>readReset(box,'/fixtures/reset-mail/open','');
  assert.equal(advanceReset(box).status,409);
  deliverReset(box);
  assert.equal(open()?.headers.get('location'),'/identity/update-password?step=update');
  deliverReset(box);
  assert.equal(advanceReset(box).status,204);
  assert.equal(open()?.headers.get('location'),'/identity/auth-error?step=expired');
  assert.equal(open()?.status,410);
});

test('private invitation mail keeps the verified address, installation and production continuation',async()=>{
  const hub=world('hub','http://127.0.0.1:4000');
  const site=world('continue-to-app','http://127.0.0.1:4001');
  const inbox=()=>invitationMail(hub,site,site.installation.origin);
  const message=await inbox().text();
  assert.ok(message.includes('href="http://127.0.0.1:4001/dashboard/invitations?invitationId=welcome&amp;next=/dashboard/teams/fractalsynapse/apps/workbench/environments/production"'));
  assert.ok(!site.teams.some(t=>t.id==='fractalsynapse'));
  const invite=site.invitations[0]!;
  invite.status='accepted';
  assert.equal(inbox().status,409);
  invite.status='pending';
  invite.address='wrong@example.test';
  assert.equal(inbox().status,409);
  invite.address=site.session.verifiedPrimaryEmail!;
  site.apps.find(a=>a.id==='fractalsynapse-workbench')!.environments=['staging'];
  assert.equal(inbox().status,409);
});

test('only the hub login and release retry accept a simulated login failure',()=>{
  assert.equal(loginFailure('login','credentials-rejected'),'/sign-in?step=invalid');
  assert.equal(loginFailure('invalid','session-expired'),'/identity/session-expired?step=timeout');
  assert.equal(loginFailure('login','session-expired'),'/identity/session-expired');
  assert.equal(loginFailure('login','access-denied'),'/identity/auth-error');
  assert.equal(loginFailure('invalid','access-denied'),'/identity/auth-error?step=error');
  for (const step of ['first','private','register','verify','github','required'])
    assert.equal(loginFailure(step,'access-denied'),undefined);
  assert.equal(loginFailure('login','/dashboard'),undefined);
});

test('offline identity guards are installed before stylesheets and credentials can be reached',async()=>{
  const {identityPage,templates}=await import('../src/server/identity.ts');
  for (const route of Object.keys(templates) as (keyof typeof templates)[]) {
    const html=await identityPage(route,'/preview/local').text();
    const end=html.indexOf('</script>');
    const guard=html.slice(0,end);
    assert.ok(end>0 && end<html.indexOf('<body'),route);
    assert.doesNotMatch(guard,/<(?:link|input|form)\b/);
    for (const event of ['beforeinput','submit'])
      assert.ok(guard.includes("document.addEventListener('"+event+"', event => event.preventDefault(), true)"),route);
  }
});
