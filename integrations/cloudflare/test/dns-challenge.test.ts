import assert from 'node:assert/strict';
import test from 'node:test';
import { connectChallenge } from '../src/dns-challenge.ts';

test('DNS-01 cleanup deletes only the recorded challenge value', async () => {
  const zone = { id: 'a'.repeat(32), name: 'example.net' };
  const owner = '_acme-challenge.runner.example.net';
  const existing = { id: 'b'.repeat(32), name: owner, type: 'TXT', content: 'unrelated text' };
  const created = { id: 'c'.repeat(32), name: owner, type: 'TXT', content: 'A'.repeat(43) };
  const records = [existing];
  const connection = connectChallenge({ zone, owner, broker: {
    async request(path, action) {
      assert.ok(path.startsWith('/zones/' + zone.id + '/dns_records'));
      if (action?.method === 'POST') {
        assert.deepEqual(action.body, { name: owner, content: created.content, ttl: 120, type: 'TXT' });
        records.push(created);
        return { success: true, result: created };
      }
      if (action?.method === 'DELETE') {
        assert.ok(path.endsWith('/' + created.id));
        records.pop();
        return { success: true, result: { id: created.id } };
      }
      return { success: true, result: records };
    },
  } });
  const proof = await connection.present(created.content);
  assert.equal(await connection.observed(proof), true);
  await assert.rejects(connection.remove({ ...proof, value: 'D'.repeat(43) }));
  await connection.remove(proof);
  await connection.remove(proof);
  assert.deepEqual(records, [existing]);
  assert.throws(() => connectChallenge({ zone, owner: '_acme-challenge.other.net', broker: { async request() { assert.fail(); } } }));
});
