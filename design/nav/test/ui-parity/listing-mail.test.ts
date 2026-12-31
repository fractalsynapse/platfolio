import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../../fixtures/entities/world.ts';
import {listingMail,listingMessage} from '../../../fixtures/runtime/listing-mail.ts';

test('Listing history rejects unrelated releases, wrong status and stale ownership',()=>{
  const origin='http://127.0.0.1:4328';
  for (const kind of ['draft','retired','unlisted'] as const) {
    const source=world('edition-manage',origin);
    const target=world(listingMail[kind].scenario,origin);
    const before=structuredClone(source.editions);
    const send=()=>listingMessage(source,target,kind,origin).status;
    assert.equal(send(),200);
    assert.deepEqual(source.editions,before);
    const owner=target.teams.find(t=>t.id==='product-engineering')!;
    owner.role='member';
    assert.equal(send(),409);
    owner.role='owner';
    const listing=target.editions.listings.find(l=>l.id==='field-notes')!;
    listing.status='published';
    assert.equal(send(),409);
    listing.status=kind;
    assert.equal(send(),200);
    const release=target.editions.releases.find(r=>r.listingId==='field-notes')!;
    release.pin.digest='sha256:'+'f'.repeat(64);
    assert.equal(send(),409);
  }
});
