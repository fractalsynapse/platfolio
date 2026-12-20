import { readFile } from 'node:fs/promises';
import { serverNativeDistribution } from '../../../../packages/contracts/src/runtime-integration.ts';
import { runnerFingerprint, runnerPublicKey } from '../../src/fleet/server-runner-wire.ts';

export async function renderNativePublisherMigration(
  descriptor: unknown, version: string, issuerApi: string, previousKey: string, replacementKey: string,
) {
  runnerPublicKey(previousKey);
  runnerPublicKey(replacementKey);
  const api = new URL(issuerApi);
  const distribution = serverNativeDistribution.parse(descriptor);
  const target = distribution.targets.find(({ platform }) => platform === 'debian-x86_64');
  const packageUrl = target && new URL(target.artifact);
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
      api.protocol !== 'https:' || api.origin !== issuerApi || previousKey === replacementKey ||
      distribution.publisherKeyId !== 'ed25519-' + runnerFingerprint(replacementKey).slice(7) || !packageUrl ||
      packageUrl.protocol !== 'https:' || packageUrl.username || packageUrl.password || packageUrl.search || packageUrl.hash ||
      !packageUrl.pathname.split('/').includes(version) || !target) {
    throw new Error('Use the exact native release and its reviewed publisher keys');
  }
  const variables = {
    issuer_api: api.origin,
    release_version: version,
    previous_key: previousKey,
    replacement_key: replacementKey,
    package_url: packageUrl.href,
    package_sha: target.artifactDigest.slice('sha256:'.length),
  };
  const assignments = Object.entries(variables).map(([name, value]) => name + "='" + value.replaceAll("'", "'\\" + "''") + "'");
  const script = await readFile(new URL('native-publisher-migration.sh', import.meta.url), 'utf8');
  return ['#!/bin/sh', ...assignments, script].join('\n');
}
