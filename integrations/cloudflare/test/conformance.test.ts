import assert from 'node:assert/strict';
import test from 'node:test';
import integration from '../src/index.ts';

test('creates a CNAME with separate readback and confines requests to the authorized zone', async () => {
  const zoneId = 'a'.repeat(32);
  const record = { id: 'b'.repeat(32), name: 'app.example.com', type: 'CNAME', content: 'target.example.net', proxied: false };
  const calls: string[] = [];
  let created = false;
  const dns = integration().dns.connect({
    zoneId, zoneName: 'example.com',
    async request(path, write) {
      assert.ok(path.startsWith('/zones/' + zoneId + '/dns_records'));
      calls.push(write?.method ?? 'GET');
      if (write) {
        assert.equal(write.body.content, record.content);
        created = true;
        return { success: true, result: record };
      }
      return { success: true, result: created ? [record] : [] };
    },
  });
  await assert.rejects(dns.reconcile({ name: 'app.example.com.attacker.invalid', target: record.content }), /authorized DNS zone/);
  assert.deepEqual(await dns.reconcile({ name: record.name, target: record.content }), record);
  await assert.rejects(dns.reconcile({ name: record.name, target: record.content }), /reviewed selection/);
  assert.deepEqual(calls, ['GET', 'POST', 'GET', 'GET']);
});

test('verifies the exact R2 bucket before returning a connection reference', async () => {
  const accountId = 'c'.repeat(32);
  const result = await integration()['object-storage'].bindBucket({
    accountId, bucketName: 'backups-prod', credentialRef: 'r2-backup-key',
    async request(path) {
      assert.equal(path, '/accounts/' + accountId + '/r2/buckets/backups-prod');
      return { success: true, result: { name: 'backups-prod' } };
    },
  });
  assert.deepEqual(result, { bucket: 'backups-prod', endpoint: 'https://' + accountId + '.r2.cloudflarestorage.com',
    region: 'auto', credentialRef: 'r2-backup-key' });
});
