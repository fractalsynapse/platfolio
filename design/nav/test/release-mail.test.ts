import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {releaseMessage,releaseMail,releaseNotice} from '../../fixtures/runtime/release-mail.ts';

const base='http://127.0.0.1:4329';
for (const event of Object.keys(releaseMail)) {
  if (!releaseNotice(event)) throw Error(event);
  test(event+' validates the publishing actor and record',()=>{
    const from=event==='compare-public'?'edition-edit':event.startsWith('grant-')?'edition-manage':
      event==='workbench-listing'?'edition-from-app':'edition-list';
    const source=world(from,base);
    const target=world(releaseMail[event].scenario,base);
    const read=()=>releaseMessage(source,target,event,base).status;
    assert.equal(read(),200);
    source.session.subjectId='other';
    assert.equal(read(),409);
    source.session.subjectId='adrian';
    if (event==='grant-expired') target.editions.coverage.get('product-engineering')!.endsAt='2027-04-01T00:00:00Z';
    else if (event==='compare-public') source.editions.listings.find(l=>l.id==='field-notes')!.status='published';
    else if (event==='workbench-listing') target.deployments.entries.splice(0);
    else target.editions.releases.splice(0);
    assert.equal(read(),409);
  });
}
