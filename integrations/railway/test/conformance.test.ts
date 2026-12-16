import assert from 'node:assert/strict';
import test from 'node:test';
import integration from '../src/index.ts';
import { RailwayInfraProvider } from '../../../packages/contracts/src/railway-provider.ts';
import { railwayInstallationAccess } from '../../../packages/contracts/src/railway-installation.ts';
import { railwayVolumeBackups } from '../../../packages/contracts/src/railway-backups.ts';

test('reuses the hosting, installation, and backup provider seams', () => {
  const adapters = integration();
  async function unexpectedAccess(): Promise<never> { throw new Error('Provider construction must not read credentials'); }
  assert.ok(adapters.hosting.provider({
    workspaceId: 'local-workspace',
    credentials: { workspace: unexpectedAccess, forEnvironment: unexpectedAccess },
  }) instanceof RailwayInfraProvider);
  assert.equal(adapters.installation.bind, railwayInstallationAccess);
  assert.equal(adapters['volume-backup'].list, railwayVolumeBackups);
});
