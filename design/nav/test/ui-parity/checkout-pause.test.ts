import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../../fixtures/entities/world.ts';
import {publicationEvent} from '../../../fixtures/operations/publication-event.ts';

test('a checkout pause changes only active offers on the public listing and cannot replay',()=>{
  const origin='http://127.0.0.1:4328';
  const visitor=world('public',origin);
  const other=world('public',origin);
  assert.equal(publicationEvent(visitor,'checkout-paused'),true);
  assert.equal(publicationEvent(visitor,'checkout-paused'),false);
  assert.equal(visitor.commerce.checkoutPaused,true);
  assert.equal(other.commerce.checkoutPaused,false);
  assert.deepEqual(visitor.commerce.offers,world('checkout-paused',origin).commerce.offers);
  assert.equal(publicationEvent(other,'retired'),true);
  assert.equal(publicationEvent(other,'checkout-paused'),false);
  assert.equal(publicationEvent(world('spoke',origin),'checkout-paused'),false);
});
