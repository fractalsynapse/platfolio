import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { inspectIntegrationTarball, integrationTarballIntegrity } from '../../../../packages/integration-marketplace/src/index.ts';
import { packIntegration } from '../../../../scripts/integration-release.ts';
const connectionString = process.env.PLATFOLIO_DB_URL;
if (!connectionString || !['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname)) {
  throw new Error('Run this fixture against the local browser rehearsal database');
}
const tmp = await mkdtemp(join(tmpdir(), 'platfolio-integration-browser-'));
const store = new PostgresStore({ connectionString });
try {
  const version = '0.0.0-rehearsal';
  const packed = await packIntegration('railway', version, '0'.repeat(40), tmp);
  const official = await store.runtimeIntegrations.retain(await inspectIntegrationTarball({ name: '@platfolio/railway', version },
    await readFile(join(tmp, packed.file)), packed.integrity));
  const name = '@platfolio-fixtures/zone';
  await writeFile(join(tmp, 'package.json'), JSON.stringify({ name, version, platfolioIntegration: {
    format: 1, sdk: '1.0.0', entry: './index.mjs', capabilities: [{ name: 'dns', targets: [{ role: 'spoke', process: 'installation-worker' }],
      permissions: [{ operation: 'manage-dns', resource: 'dns-zone', access: 'write' }] }] },
  }));
  await writeFile(join(tmp, 'index.mjs'), 'export default () => ({ dns: { verify: () => true } });');
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json'], { cwd: tmp, encoding: 'utf8' }));
  const bytes = await readFile(join(tmp, filename));
  const community = await store.runtimeIntegrations.retain(await inspectIntegrationTarball({ name, version }, bytes, integrationTarballIntegrity(bytes)));
  for (const [release, placement] of [[official, 'hub_and_spokes'], [community, 'spokes_only']] as const) {
    await store.runtimeIntegrations.retainPublication({ ...release, placement, publisher: 'Local fixture', publishedAt: new Date().toISOString() });
  }
} finally {
  await store.close();
  await rm(tmp, { recursive: true, force: true });
}
