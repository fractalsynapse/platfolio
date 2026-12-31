import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {backupMessage,backupMail} from '../../fixtures/runtime/backup-mail.ts';

const hub=()=>world('hub','http://127.0.0.1:4100');
const origin='http://127.0.0.1:4200';
for (const kind of ['inventory','empty','overdue'] as const) {
  test('owner notification follows the '+kind+' backup record only',async()=>{
    const sender=hub();
    const site=world(backupMail[kind].scenario,origin);
    const before=structuredClone(site.admin.backup);
    const mail=backupMessage(sender,site,kind,origin);
    assert.equal(mail.status,200);
    assert.ok((await mail.text()).includes('href="'+origin+'/dashboard/administration/recovery"'));
    assert.deepEqual(site.admin.backup,before);
    assert.equal(backupMessage(sender,site,kind==='empty'?'inventory':'empty',origin).status,409);
    site.session.verifiedPrimaryEmail='other@studio.example';
    assert.equal(backupMessage(sender,site,kind,origin).status,409);
  });
}
test('no backup alert can cross a missing hub relationship or an invalid restore point',()=>{
  const sender=hub(), site=world('admin-inventory',origin);
  sender.spokes.splice(0);
  assert.equal(backupMessage(sender,site,'inventory',origin).status,409);
  site.admin.points[0]!.status='invalid';
  assert.equal(backupMessage(hub(),site,'inventory',origin).status,409);
});
