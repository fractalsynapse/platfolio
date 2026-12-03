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
import { copyImage, customerRegistryOrigin } from './customer-marketplace-retention.ts';

type Publication = {
  api: string; teamId: string; platformId: string; version: string; token: string | (() => Promise<string>); intentId?: string;
  compose: string; inventory: string; configuration: string; service: string; offer: 'free' | 'maintenance';
} & ({ builtImage: string; spoke?: never } | {
  builtImage?: never; spoke: { image: string; digest: string; username: string; password: string };
});
const docker = promisify(execFile);

/** Upload a prebuilt image or copy an exact spoke image, then publish the resulting digest. */
export async function publishMarketplaceBundle(input: Publication) {
  const api = customerRegistryOrigin(input.api);
  const { version } = MarketplaceArtifactVersionSchema.parse({ version: input.version });
  const configured = parseComposeDeploymentConfiguration(input.configuration);
  const metadata = configured.platform.metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('Supply platform metadata in the companion configuration');
  const configuration = stringify({ ...configured, platform: { ...configured.platform, metadata: { ...metadata, version } } });
  const namespace = artifactNamespace(input.platformId, version);
  const path = input.intentId ? '/api/v1/marketplace/github/releases/' + encodeURIComponent(input.intentId) : `/api/v1/teams/${encodeURIComponent(input.teamId)}/marketplace/platforms/${encodeURIComponent(input.platformId)}`;
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(input.service) || !input.token || input.builtImage?.startsWith('-')) {
    throw new Error('Supply a built image, its Compose service, and the publisher credential');
  }
  const spoke = input.spoke;
  const source = spoke && /^([A-Za-z0-9.-]+(?::[0-9]+)?)\/(platfolio\/[a-f0-9]{64}\/projects\/[a-z0-9]+(?:[-_][a-z0-9]+)*)$/.exec(spoke.image);
  if (spoke && (!source || !/^sha256:[a-f0-9]{64}$/.test(spoke.digest) ||
      !/^[a-f0-9-]{36}$/.test(spoke.username) || !/^[A-Za-z0-9_-]{43}$/.test(spoke.password))) {
    throw new Error('Configure the spoke image repository and its CI key, then select an exact digest.');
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
  describe(spoke?.digest ?? `sha256:${'0'.repeat(64)}`);
  const auth = Buffer.from(`${grant.username}:${grant.password}`).toString('base64');
  let digest: string;
  if (spoke && source) {
    const origin = customerRegistryOrigin((api.protocol === 'http:' && source[1]!.startsWith('127.0.0.1:') ? 'http://' : 'https://') + source[1]);
    const authorization = 'Basic ' + Buffer.from(`${spoke.username}:${spoke.password}`).toString('base64');
    const from = { repo: source[2]!, tag: 'unused', digest: spoke.digest };
    const to = { repo: namespace + '/' + input.service, tag: 'release', digest: spoke.digest };
    await copyImage({ origin: origin.origin, authorization }, { origin: registry.origin, authorization: 'Basic ' + auth }, from, to);
    digest = spoke.digest;
  } else {
    if (!input.builtImage) throw new Error('Supply a built image.');
    digest = await pushBuiltImage(input.builtImage, image, registry.host, auth);
  }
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
}

async function pushBuiltImage(builtImage: string, image: string, host: string, auth: string) {
  const config = mkdtempSync(join(tmpdir(), 'platfolio-publisher-'));
  try {
    writeFileSync(join(config, 'config.json'), JSON.stringify({ auths: { [host]: { auth } } }), { mode: 0o600 });
    await docker('docker', ['tag', builtImage, image]);
    let push: string;
    try { ({ stdout: push } = await docker('docker', ['--config', config, 'push', image], { encoding: 'utf8' })); }
    catch { throw new Error('Cannot push the built image with the marketplace upload grant'); }
    const digest = /^release: digest: (sha256:[a-f0-9]{64}) size: \d+\s*$/m.exec(push)?.[1];
    if (!digest) throw new Error('Docker did not confirm the digest of the pushed release');
    return digest;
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
    'spoke-digest': { type: 'string' },
  } });
  const intentId = values.intent;
  if (intentId && !/^[0-9a-f-]{36}$/.test(intentId)) throw new Error('Supply the GitHub publishing intent from the dispatch.');
  const token = intentId ? () => githubJobToken(intentId) : process.env.PLATFOLIO_PUBLISH_TOKEN;
  const spokeDigest = values['spoke-digest'];
  const spokeImage = process.env.PLATFOLIO_CI_IMAGE;
  const spokeUser = process.env.PLATFOLIO_CI_REGISTRY_USER;
  const spokePassword = process.env.PLATFOLIO_CI_REGISTRY_PASSWORD;
  const source = spokeDigest && spokeImage && spokeUser && spokePassword && !values.image
    ? { spoke: { image: spokeImage, digest: spokeDigest, username: spokeUser, password: spokePassword } }
    : values.image && !spokeDigest ? { builtImage: values.image } : undefined;
  if (!values.api || !values.team || !values.platform || !values.version || !values.compose || !values.inventory ||
      !values.configuration || !values.service || !source || !token || !['free', 'maintenance'].includes(values.offer!)) {
    throw new Error('Supply the hub, team, platform, version, recipe files, service, publisher credential and exactly one image source.');
  }
  const release = await publishMarketplaceBundle({
    api: values.api, teamId: values.team, platformId: values.platform, version: values.version, token, ...(intentId ? { intentId } : {}),
    compose: readFileSync(values.compose, 'utf8'), inventory: readFileSync(values.inventory, 'utf8'),
    configuration: readFileSync(values.configuration, 'utf8'), service: values.service, ...source,
    offer: values.offer === 'free' ? 'free' : 'maintenance',
  });
  process.stdout.write(JSON.stringify(release) + '\n');
}
