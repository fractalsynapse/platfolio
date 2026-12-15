import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { HttpRailwayTransport } from '../packages/contracts/src/railway-transport.ts';
import { managedInstallerDatabase, renderRailwayInstaller } from '../packages/deployments/src/hosting/railway-installer.ts';
import { resolveCheckoutCandidate } from '../packages/manifest/src/platform-candidate.ts';

if (import.meta.url === 'file://' + process.argv[1]) {
  const { values } = parseArgs({ options: { candidate: { type: 'string' }, registry: { type: 'string' }, environment: { type: 'string' }, 'release-tag': { type: 'string' } } });
  if (!values.candidate || !values.registry) throw new Error('Pass --candidate and --registry to render the installer');
  const { releaseTag } = resolveCheckoutCandidate(values.candidate, fileURLToPath(new URL('..', import.meta.url)), values['release-tag']);
  const environment = values.environment ?? 'staging';
  if (environment !== 'staging' && environment !== 'production') throw new Error('Choose staging or production');
  const token = process.env.RAILWAY_TOKEN;
  if (!token) throw new Error('Supply a Railway workspace grant to resolve the current PostgreSQL template.');
  const database = await managedInstallerDatabase({ transport: new HttpRailwayTransport(), credential: { kind: 'workspace', token } });
  const installer = await renderRailwayInstaller(values.candidate, values.registry, database, environment, undefined, undefined, undefined,
    releaseTag ? { releaseTag } : undefined);
  // Railway expands references in its own variables. Preserve the JSON until the hub decodes it.
  process.stdout.write(JSON.stringify(installer, null, 2).replaceAll('$', '\\u0024') + '\n');
}
