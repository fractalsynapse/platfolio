import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { stringify } from 'yaml';
import { artifactNamespace } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { MarketplaceArtifactGrantSchema, MarketplaceArtifactVersionSchema, MarketplaceBundlePublicationSchema, MarketplacePlatformAcquisitionInputSchema, marketplacePlatformDescriptorDigest } from '../packages/contracts/src/marketplace-release.ts';
import { marketplaceBundleManifest } from '../packages/manifest/src/marketplace-bundle.ts';
import { parseComposeDeploymentConfiguration } from '../packages/manifest/src/compose.ts';
import { customerRegistryOrigin } from './customer-marketplace-retention.ts';

type Publication = {
  api: string; teamId: string; platformId: string; version: string; token: string | (() => Promise<string>); intentId?: string;
  compose: string; inventory: string; configuration: string; service: string; builtImage: string; offer: 'free' | 'maintenance';
};
const docker = promisify(execFile);

/** Push a prebuilt image and publish the resulting exact digest. CI owns the one build. */
export async function publishMarketplaceBundle(input: Publication) {
  const api = customerRegistryOrigin(input.api);
  const { version } = MarketplaceArtifactVersionSchema.parse({ version: input.version });
  const configured = parseComposeDeploymentConfiguration(input.configuration);
  const metadata = configured.platform.metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('Supply platform metadata in the companion configuration');
  const configuration = stringify({ ...configured, platform: { ...configured.platform, metadata: { ...metadata, version } } });
  const namespace = artifactNamespace(input.platformId, version);
  const path = input.intentId ? '/api/v1/marketplace/github/releases/' + encodeURIComponent(input.intentId) : `/api/v1/teams/${encodeURIComponent(input.teamId)}/marketplace/platforms/${encodeURIComponent(input.platformId)}`;
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(input.service) || !input.token || input.builtImage.startsWith('-')) {
    throw new Error('Supply a built image, its Compose service, and the publisher credential');
  }
  async function post(action: string, body: object) {
    const token = typeof input.token === 'string' ? input.token : await input.token();
    const reply = await fetch(new URL(path + action, api), { method: 'POST', redirect: 'error',
      signal: AbortSignal.timeout(40_000), headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!reply.ok) throw new Error(`Marketplace ${action.slice(1)} rejected the request (${reply.status})`);
    return reply.json() as Promise<unknown>;
  }
  const grant = MarketplaceArtifactGrantSchema.parse(await post('/uploads', { version }));
  const registry = customerRegistryOrigin(grant.registry);
  if (grant.namespace !== namespace || Date.parse(grant.expiresAt) <= Date.now() ||
      (registry.protocol === 'http:' && api.hostname !== '127.0.0.1')) throw new Error('The upload grant does not match this release');
  const image = `${registry.host}/${namespace}/${input.service}:release`;
  function describe(digest: string) {
    const pin = `${image}@${digest}`;
    const data = MarketplaceBundlePublicationSchema.parse({ version, images: [pin], bundle: {
      compose: input.compose, inventory: input.inventory, offer: input.offer,
      deployment: { configuration, services: { [input.service]: pin } },
    } });
    marketplaceBundleManifest(data.bundle, data.images, 'hosted-application', version);
    return data;
  }
  // Validate before pushing the private build to the requested release namespace.
  describe(`sha256:${'0'.repeat(64)}`);
  const config = mkdtempSync(join(tmpdir(), 'platfolio-publisher-'));
  try {
    const auth = Buffer.from(`${grant.username}:${grant.password}`).toString('base64');
    writeFileSync(join(config, 'config.json'), JSON.stringify({ auths: { [registry.host]: { auth } } }), { mode: 0o600 });
    await docker('docker', ['tag', input.builtImage, image]);
    let push: string;
    try { ({ stdout: push } = await docker('docker', ['--config', config, 'push', image], { encoding: 'utf8' })); }
    catch { throw new Error('Cannot push the built image with the marketplace upload grant'); }
    const digest = /^release: digest: (sha256:[a-f0-9]{64}) size: \d+\s*$/m.exec(push)?.[1];
    if (!digest) throw new Error('Docker did not confirm the digest of the pushed release');
    const publication = describe(digest);
    const release = MarketplacePlatformAcquisitionInputSchema.parse(await post('/bundles', publication).then((data) => {
      const { platformId, version, descriptorDigest } = data as Record<string, unknown>;
      return { platformId, version, descriptorDigest };
    }));
    const expected = marketplacePlatformDescriptorDigest({ ...publication, platformId: input.platformId, installer: 'compose-bundle@1' });
    if (release.platformId !== input.platformId || release.version !== version || release.descriptorDigest !== expected) {
      throw new Error('The marketplace returned a different release descriptor');
    }
    return release;
  } finally { rmSync(config, { recursive: true }); }
}

async function githubJobToken(intentId: string) {
  const endpoint = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const credential = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  const url = endpoint && new URL(endpoint);
  if (!credential || !url || url.protocol !== 'https:' || !url.hostname.endsWith('.actions.githubusercontent.com') ||
      url.username || url.password) throw new Error('Enable id-token: write for the GitHub publishing job');
  url.searchParams.set('audience', 'platfolio-marketplace:' + intentId);
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { authorization: 'Bearer ' + credential } });
  if (!response.ok) throw new Error('GitHub Actions did not issue a publishing identity');
  const { value } = await response.json() as { value?: unknown };
  if (typeof value !== 'string') throw new Error('GitHub Actions did not return a publishing identity');
  return value;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    api: { type: 'string' }, team: { type: 'string' }, platform: { type: 'string' }, version: { type: 'string' },
    compose: { type: 'string' }, inventory: { type: 'string' }, configuration: { type: 'string' },
    intent: { type: 'string' }, service: { type: 'string' }, image: { type: 'string' }, offer: { type: 'string', default: 'maintenance' },
  } });
  const intentId = values.intent;
  if (intentId && !/^[0-9a-f-]{36}$/.test(intentId)) throw new Error('Supply the GitHub publishing intent from the dispatch.');
  const token = intentId ? () => githubJobToken(intentId) : process.env.PLATFOLIO_PUBLISH_TOKEN;
  if (!values.api || !values.team || !values.platform || !values.version || !values.compose || !values.inventory ||
      !values.configuration || !values.service || !values.image || !token || !['free', 'maintenance'].includes(values.offer!)) {
    throw new Error('Supply the hub, team, platform, version, recipe files, service and built image, and the publisher credential');
  }
  const release = await publishMarketplaceBundle({
    api: values.api, teamId: values.team, platformId: values.platform, version: values.version, token, ...(intentId ? { intentId } : {}),
    compose: readFileSync(values.compose, 'utf8'), inventory: readFileSync(values.inventory, 'utf8'),
    configuration: readFileSync(values.configuration, 'utf8'), service: values.service, builtImage: values.image,
    offer: values.offer === 'free' ? 'free' : 'maintenance',
  });
  process.stdout.write(JSON.stringify(release) + '\n');
}
