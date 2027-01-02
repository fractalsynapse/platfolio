import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {acquisitionMessage,acquisitionMail} from '../../fixtures/runtime/acquisition-mail.ts';

const base='http://127.0.0.1:4329';
for (const event of ['field-covered','field-ended','field-update','field-pins'] as const) {
  test(event+' requires a matching acquisition history',()=>{
    const from=event==='field-update'?'app-purchase':event==='field-pins'?'edition-covered':'edition-retained';
    const source=world(from,base);
    const target=world(acquisitionMail[event].scenario,base);
    const read=()=>acquisitionMessage(source,target,event,base).status;
    assert.equal(read(),200);
    target.session.subjectId='other';
    assert.equal(read(),409);
    target.session.subjectId='adrian';
    if (event==='field-ended') target.editions.coverage.get('product-engineering')!.state='active';
    if (event==='field-update') source.deployments.entries.splice(0);
    if (event==='field-pins') source.editions.retained.delete('field-022');
    if (event==='field-covered') target.editions.coverage.get('product-engineering')!.coveredReleaseIds=['0.2.1'];
    assert.equal(read(),409);
  });
}
