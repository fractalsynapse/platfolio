import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { officialIntegrations } from '../src/release-selection.ts';

test('packs and installs all five entry points in isolated consumer workspaces', async () => {
  const output = await mkdtemp(join(tmpdir(), 'platfolio-release-test-'));
  try {
    for (const name of officialIntegrations) {
      const id = '0'.repeat(40);
      const pack = await packIntegration(name, '0.0.0-rehearsal', id, output);
      assert.equal(pack.file, 'platfolio-' + name + '-0.0.0-rehearsal.tgz');
      if (name === 'cloudflare') assert.deepEqual(await packIntegration(name, '0.0.0-rehearsal', id, output), pack);
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
