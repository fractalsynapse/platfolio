import { createHash, randomUUID } from 'node:crypto';
import type { RequestListener } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { matchesWorkerCredential, type ExtensionDescriptor } from '@platfolio/kernel';
import { cordisIntegrationDriver } from '../../../packages/kernel/src/runtime-integrations.ts';
import {
  cloudflareZoneProjection, type CloudflareGrant, type CloudflareReview, type CloudflareTarget,
} from '../../../packages/contracts/src/cloudflare-domain-integration.ts';
import { installationIntegrationCommand, type InstallationIntegrationCommand } from '../../../packages/contracts/src/installation-integration.ts';
import type { scopedProviderCommand } from '../../../packages/contracts/src/scoped-provider-command.ts';

type Driver = ReturnType<typeof cordisIntegrationDriver>;
type Mounted = Awaited<ReturnType<Driver['start']>>;
type Registration = { name: string; releaseId: string; digest: string; mount: Mounted; platformId?: string; users: number; expires?: ReturnType<typeof setTimeout> };
type DnsRecord = { id: string; content: string; proxied: boolean };
type Request = (path: string, write?: { method: 'POST' | 'PATCH'; body: Record<string, unknown> }) => Promise<unknown>;
type DnsBinding = { connect(input: { zoneId: string; zoneName: string; request: Request }): {
  list(hostname: string): Promise<DnsRecord[]>;
  reconcileOwnership(input: { domain: string; value: string }): Promise<void>;
  reconcile(input: { name: string; target: string; recordId?: string; recordTarget?: string }): Promise<DnsRecord>;
} };
interface WorkerOptions {
  workerKey: string;
  team: string;
  directory: string;
  marketplace: { browseProduct(path: string, query: Record<string, string | number>): Promise<{ status: number; body?: unknown }> };
  bao: { readCloudflareGrant(scope: CloudflareTarget): Promise<{ grant: CloudflareGrant; version: number } | undefined> };
}

function scopedCloudflareRequest(grant: CloudflareGrant, hostname: string, request: typeof fetch): Request {
  const collection = '/zones/' + grant.zoneId + '/dns_records';
  const zone = '/zones/' + grant.zoneId;
  const expectedRecords = collection + '?' + String(new URLSearchParams({ type: 'CNAME', 'name.exact': hostname, per_page: '2' }));
  const ownershipName = '_railway-verify.' + hostname;
  return async (path, write) => {
    const parameters = path.startsWith(collection + '?') ? new URLSearchParams(path.slice(collection.length + 1)) : undefined;
    const ownershipQuery = parameters?.get('type') === 'TXT' && parameters.get('name.exact') === ownershipName &&
      parameters.get('per_page') === '100' && [...parameters.keys()].length === 3;
    const exactRecordWrite = write?.method === 'POST' ? path === collection :
      path.startsWith(collection + '/') && /^[a-f0-9]{32}$/.test(path.slice(collection.length + 1));
    const cnameWrite = exactRecordWrite && write?.body.name === hostname && write.body.type === 'CNAME' && write.body.proxied === false;
    const ownershipWrite = path === collection && write?.method === 'POST' && write.body.name === ownershipName &&
      write.body.type === 'TXT' && typeof write.body.content === 'string' && /^[a-zA-Z0-9._=:/+-]{1,255}$/.test(write.body.content);
    const allowed = write ? cnameWrite || ownershipWrite : path === zone || path === expectedRecords || ownershipQuery;
    if (!allowed) throw new Error('The Cloudflare request exceeds the authorized hostname and record type');
    const response = await request(new URL('/client/v4' + path, 'https://api.cloudflare.com'), {
      method: write?.method ?? 'GET', redirect: 'error', signal: AbortSignal.timeout(7000),
      headers: { Authorization: 'Bearer ' + grant.token, ...(write ? { 'Content-Type': 'application/json' } : {}) },
      ...(write ? { body: JSON.stringify(write.body) } : {}),
    });
    if (!response.ok) throw new Error('Cloudflare did not confirm the scoped DNS request');
    return response.json();
  };
}

async function dnsConnection(worker: WorkerOptions, mounted: Mounted, scope: CloudflareTarget, request: typeof fetch) {
  if (worker.team !== scope.teamId) return;
  const found = await worker.bao.readCloudflareGrant(scope);
  const grant = found?.grant;
  if (!grant || !(scope.hostname === grant.zoneName || scope.hostname.endsWith('.' + grant.zoneName))) return;
  const call = scopedCloudflareRequest(grant, scope.hostname, request);
  const seen = cloudflareZoneProjection.parse(await call('/zones/' + grant.zoneId)).result;
  if (seen.id !== grant.zoneId || seen.name !== grant.zoneName) return;
  const binding = mounted.bindings.dns as DnsBinding | undefined;
  if (!binding || typeof binding.connect !== 'function') return;
  return { zoneId: grant.zoneId, zoneName: grant.zoneName, vaultRevision: found.version, dns: binding.connect({
    zoneId: grant.zoneId, zoneName: grant.zoneName, request: call,
  }) };
}

export function installationIntegrationWorker(worker: WorkerOptions, request: typeof fetch = fetch) {
  const running = new Map<string, Registration>();
  const driver = cordisIntegrationDriver();
  let preparing = 0;
  async function verifyAdmission(command: Extract<InstallationIntegrationCommand, { action: 'prepare' }>) {
    const directory = join(worker.directory, 'verified-integration-releases');
    const path = join(directory, command.releaseId);
    const { name, version } = command.manifest;
    const expected = JSON.stringify([name, version, command.digest]);
    const cached = await readFile(path, 'utf8').catch(() => undefined);
    if (cached === expected ||
        name === '@platfolio/cloudflare' && cached === JSON.stringify([command.digest, version])) return true;
    const catalogIds = [name.slice('@platfolio/'.length), 'npm-' + createHash('sha256').update(JSON.stringify(name)).digest('hex')];
    let admitted = false;
    for (const id of catalogIds) {
      const admission = await worker.marketplace.browseProduct('/integrations/' + encodeURIComponent(id) + '/releases/' + command.releaseId, {});
      const release = admission.body as Record<string, unknown> | undefined;
      if (admission.status === 200 && release?.id === command.releaseId && release.package === name &&
          release.version === version && release.bundleDigest === command.digest && release.placement === 'hub_and_spokes') {
        admitted = true;
        break;
      }
      if (admission.status !== 404) return false;
    }
    if (!admitted) return false;
    await mkdir(directory, { mode: 0o700, recursive: true });
    await writeFile(path, expected, { mode: 0o600 });
    return true;
  }
  async function close(handle: string) {
    const binding = running.get(handle);
    if (!binding) return;
    running.delete(handle);
    clearTimeout(binding.expires);
    if (!binding.users) await binding.mount.dispose();
  }
  function touch(handle: string, registration: Registration) {
    clearTimeout(registration.expires);
    registration.expires = setTimeout(() => void close(handle).catch(() => undefined), 120_000).unref();
    running.set(handle, registration);
  }
  const handler: RequestListener = (incoming, response) => {
    function reply(status: number, body: unknown = null) {
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify(body));
    }
    if (incoming.method !== 'POST' || !matchesWorkerCredential(incoming.headers.authorization, worker.workerKey)) return reply(404);
    void (async () => {
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 12 * 1024 * 1024) return reply(422);
        chunks.push(chunk);
      }
      const input = installationIntegrationCommand.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      if (!input.success) return reply(422);
      const command = input.data;
      if (worker.team !== ('teamId' in command ? command.teamId : command.scope.teamId)) return reply(404);
      if (command.action === 'status') return reply(200, { ready: true });
      if (command.action === 'prepare') {
        const handle = randomUUID();
        const bundle = Buffer.from(command.bundle, 'base64');
        if ('sha256:' + createHash('sha256').update(bundle).digest('hex') !== command.digest || running.size + preparing >= 64) return reply(422);
        preparing++;
        try {
          const capabilities = command.manifest.platfolioIntegration.capabilities
            .filter(({ targets }) => targets.some(target => target.role === 'spoke' && target.process === 'installation-worker')).map(item => item.name);
          if (!capabilities.length) return reply(422);
          if (!await verifyAdmission(command)) return reply(403);
          const mount = await driver.start({ revision: { scope: { kind: 'workspace' }, package: command.manifest.name,
            releaseId: command.releaseId, changeId: handle, revision: 1, installationRole: 'spoke' },
            artifact: { bundle, tarball: new Uint8Array(), evidence: {
              manifest: command.manifest, bundleDigest: command.digest, tarballDigest: command.digest, integrity: '',
            } }, capabilities, target: { role: 'spoke', process: 'installation-worker' } });
          const name = command.manifest.name;
          const factory = name === '@platfolio/railway' ? 'createSpoke' : name === '@platfolio/github' ? 'createConnection' : undefined;
          if (factory && !capabilities.every(capability =>
            typeof (mount.bindings[capability] as Record<string, unknown> | undefined)?.[factory] === 'function')) {
            await mount.dispose();
            return reply(422);
          }
          if (name === '@platfolio/github' && capabilities.includes('registry') &&
              typeof (mount.bindings.registry as { pull?: unknown }).pull !== 'function') {
            await mount.dispose();
            return reply(422);
          }
          touch(handle, { name, releaseId: command.releaseId, digest: command.digest, mount, ...(command.platformId ? { platformId: command.platformId } : {}), users: 0 });
          return reply(201, { handle, capabilities });
        } finally {
          preparing--;
        }
      }
      if (command.action === 'close') { await close(command.handle); return reply(200); }
      const active = running.get(command.handle);
      if (active?.name !== '@platfolio/cloudflare') return reply(404);
      touch(command.handle, active);
      const selection = await dnsConnection(worker, active.mount, command.scope, request);
      if (!selection) return reply(422, { blocker: 'Authorize a Cloudflare zone for this platform and environment.' });
      const { dns, ...grant } = selection;
      if (command.action === 'preview') {
        const [record, extra] = await dns.list(command.scope.hostname);
        if (extra || record?.proxied) return reply(409, { blocker: 'Check the existing Cloudflare CNAME before requesting a review.' });
        const body: CloudflareReview = { ...grant, ...(record ? { recordId: record.id, recordTarget: record.content } : {}) };
        return reply(200, body);
      }
      const { review, canonicalTarget } = command;
      if (review.zoneId !== grant.zoneId || review.zoneName !== grant.zoneName || review.vaultRevision !== grant.vaultRevision) return reply(409);
      const [previous, extra] = await dns.list(command.scope.hostname);
      if (extra || previous?.id !== review.recordId || previous?.content !== review.recordTarget || previous?.proxied) return reply(409);
      const record = await dns.reconcile({ name: command.scope.hostname, target: canonicalTarget,
        ...(review.recordId ? { recordId: review.recordId } : {}), ...(review.recordTarget ? { recordTarget: review.recordTarget } : {}) });
      if (record.content.replace(/\.$/, '') !== canonicalTarget || record.proxied) return reply(409);
      for (const value of new Set(command.ownership ?? [])) await dns.reconcileOwnership({ domain: command.scope.hostname, value });
      return reply(200, { verified: true });
    })().catch(() => { if (!response.headersSent) reply(503); else response.destroy(); });
  };
  const extension: ExtensionDescriptor = {
    id: 'runtime-installation-integrations',
    requires: ['server'],
    onBoot({ server }) {
      const remove = server.mountGateway('/runtime-integrations/installation', handler);
      const removeCloudflare = server.mountGateway('/runtime-integrations/cloudflare', handler);
      return async () => {
        remove();
        removeCloudflare();
        await Promise.allSettled([...running.keys()].map(close));
      };
    },
  };
  return {
    ...extension,
    async withBinding(handle: unknown, selection: NonNullable<ReturnType<typeof scopedProviderCommand>>,
      run: (bindings: Mounted['bindings'], releaseId: string, digest: string) => Promise<void>) {
      if (typeof handle !== 'string' || selection.target && selection.target.teamId !== worker.team) return false;
      const active = running.get(handle);
      if (!active || active.name !== selection.package || !active.mount.bindings[selection.capability] ||
          active.platformId && selection.target && active.platformId !== selection.target.id) return false;
      clearTimeout(active.expires);
      active.users++;
      try {
        await run(active.mount.bindings, active.releaseId, active.digest);
        return true;
      } finally {
        if (--active.users === 0) {
          if (running.get(handle) === active) touch(handle, active);
          else await active.mount.dispose();
        }
      }
    },
  };
}
