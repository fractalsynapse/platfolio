import { createServer, type IncomingMessage } from 'node:http';
import { chmod, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import { verifyRunnerJob } from '@platfolio/workspaces/server-runner-wire';
import { captureCheckpoint, restoreCheckpoint } from './checkpoints.ts';
import { composeCommand, fetchSpokeBundle, localSpokeSecrets, projectName, serverCompose, type Bundle } from './compose.ts';
import { jsonFile, loadConfiguration, paths, readIdentity, secureDirectory, type ServerConfig } from './config.ts';
import { runnerHttp, type Model } from './http.ts';
import { openIngress, type Destinations } from './ingress.ts';
import { docker, execute, hostPreflight } from './preflight.ts';

type Job = Model['ServerRunnerJob'];
type Report = Model['ServerRunnerJobReport'];
type LocalRecord = { bundle: Bundle; installerDigest: string; profileDigest: string; origins: Model['ServerSpokeOrigins'];
  checkpoint?: Model['ServerRunnerRecoveryPoint'] };
type Attempt = { jobId: string; stage: 'preparing' | 'writing'; record: LocalRecord };
type RunnerIdentity = Awaited<ReturnType<typeof readIdentity>>;

async function readRecord<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, 'utf8')) as T; } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function targets(origins: Model['ServerSpokeOrigins']) {
  return [
    { origin: origins.site, service: 'site', port: 4321, health: '/status' },
    { origin: origins.api, service: 'api', port: 8080, health: '/readyz' },
    { origin: origins.identity, service: 'identity', port: 8080, health: '/realms/platfolio' },
    { origin: origins.registry, service: 'worker', port: 8081, health: '/v2/' },
  ] as const;
}

async function localDestinations(directory: string, project: string, record: LocalRecord, signal?: AbortSignal) {
  const entries = await Promise.all(targets(record.origins).map(async ({ origin, service, port }) => {
    const binding = await composeCommand(directory, project, ['port', service, String(port)], signal);
    const local = /^127\.0\.0\.1:(\d+)$/.exec(binding);
    if (!local || Number(local[1]) > 65535) throw new Error('Missing private ingress binding');
    return [new URL(origin).hostname, Number(local[1])] as const;
  }));
  return Object.fromEntries(entries);
}

async function verifyLocal(directory: string, project: string, record: LocalRecord, signal: AbortSignal) {
  const images = record.bundle.images;
  const expected = { api: images.api, site: images.site, identity: images.identity, worker: images.api, database: images.database,
    vault: images.openbao, 'registry-storage': images.registry };
  try {
    await Promise.all(Object.entries(expected).map(async ([service, image]) => {
      const id = await composeCommand(directory, project, ['ps', '-q', service], signal);
      if (!/^[a-f0-9]{12,64}$/.test(id)) throw new Error('Missing container');
      const result = await execute(docker, ['inspect', '--type=container', '--format={{.Config.Image}}|{{.State.Running}}', id],
        { timeout: 5000, signal });
      if (result.stdout.trim() !== image + '|true') throw new Error('Deployment image did not match the immutable pin');
    }));
    const checks = await Promise.all(targets(record.origins).map(async ({ origin, service, health }) => {
      const result = await fetch(origin + health, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
      return result.ok || service === 'worker' && result.status === 401;
    }));
    if (!checks.every(Boolean)) return false;
    const version = await fetch(record.origins.api + '/version', { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
    if (!version.ok || version.headers.get('x-platfolio-plugin-profile') !== record.profileDigest) return false;
    const running = await version.json() as { installationRole?: string; commit?: string };
    if (running.installationRole !== 'private' || running.commit !== record.bundle.pin.sourceCommit) return false;
    const system = await fetch(record.origins.api + '/api/v2/system', { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
    if (!system.ok) return false;
    const gateway = await system.json() as { role?: string; origin?: string };
    return gateway.role === 'spoke' && gateway.origin === record.origins.site;
  } catch { return false; }
}

function observed(job: Job, record: LocalRecord) {
  return { placementId: job.reviewed.placement.placementId, installerDigest: record.installerDigest, profileDigest: record.profileDigest,
    services: { site: 'passed', api: 'passed', identity: 'passed', registry: 'passed' } } satisfies NonNullable<Report['observed']>;
}

function eligibleJob(contract: SpecDocument, settings: ServerConfig, identity: RunnerIdentity, signed: string) {
  const value = verifyRunnerJob(signed, settings.jobKey);
  if (!validateAgainst(contract, { $ref: '#/components/schemas/ServerRunnerJob' }, value).ok) return;
  const job = value as Job;
  const placement = job.reviewed.placement;
  const origins = Object.values(job.reviewed.origins);
  if (job.runnerId !== identity.runnerId || placement.runnerId !== identity.runnerId || job.scope.hubId !== identity.hubId ||
      job.scope.teamId !== identity.teamId || Date.parse(job.lease.expiresAt) <= Date.now() ||
      Date.parse(job.issuedAt) > Date.now() + 5000 || !/^[a-f0-9-]{36}$/.test(placement.placementId) ||
      new Set(origins).size !== origins.length || origins.some(origin => {
        const url = new URL(origin);
        return url.origin !== origin || url.protocol !== 'https:' || url.port || !url.hostname.endsWith('.' + settings.domain);
      })) return;
  return job;
}

async function runJob(job: Job, settings: ServerConfig, contract: SpecDocument,
  identity: RunnerIdentity & { runnerId: string; hubId: string; teamId: string }, destinations: Destinations) {
  const location = join(paths.engine, job.reviewed.placement.placementId);
  const project = projectName(job.reviewed.placement.placementId);
  const activeFile = join(location, 'active.json');
  const attemptFile = join(location, 'attempt.json');
  const active = await readRecord<LocalRecord>(activeFile);
  const previous = await readRecord<Attempt>(attemptFile);
  const http = runnerHttp(settings.api, contract, identity);
  const fence = new AbortController();
  let sequence = 0;
  let renewal: Promise<unknown> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let started = false;
  async function report(phase: Report['phase'], extra?: Partial<Report>) {
    const event = { leaseRevision: job.lease.revision, sequence: ++sequence, phase, ...extra };
    const result = await http<Model['ServerRunnerProgressReceipt']>('reportServerRunnerJob', 'jobs/' + encodeURIComponent(job.id) + '/progress', 'POST',
      { input: event, requestKey: job.id + ':' + job.lease.revision + ':' + sequence });
    if (!result || result.sequence !== sequence) throw new Error('Runner lease was not acknowledged');
    return result;
  }
  async function stopRenewals() {
    if (timer) clearInterval(timer);
    timer = undefined;
    await renewal;
  }
  try {
    if (job.lease.mode === 'reconcile') {
      const record = active?.installerDigest === job.reviewed.installer.installerDigest ? active : previous?.jobId === job.id ? previous.record : undefined;
      if (record && record.installerDigest === job.reviewed.installer.installerDigest && await verifyLocal(location, project, record, fence.signal)) {
        await jsonFile(activeFile, record);
        await report('reconciled', { reconciled: 'candidate_release', observed: observed(job, record),
          ...(record.checkpoint ? { recoveryPoint: record.checkpoint } : {}) });
      } else {
        const untouched = !previous || previous.jobId !== job.id || previous.stage === 'preparing';
        const expected = active && active.bundle.release === job.expected?.releaseId && await verifyLocal(location, project, active, fence.signal);
        await report('reconciled', { reconciled: untouched && expected ? 'expected_release' :
          untouched && !active && job.reviewed.action === 'launch' ? 'no_effect' : 'uncertain',
          ...(untouched && expected && active ? { observed: observed(job, active) } : {}) });
      }
      return;
    }

    const start = await report('started');
    if (!start.leaseExpiresAt || Date.parse(start.leaseExpiresAt) <= Date.now()) throw new Error('Runner lease expired before start');
    started = true;
    timer = setInterval(() => {
      if (renewal || fence.signal.aborted) return;
      renewal = report('applying').then(() => undefined, () => fence.abort()).finally(() => { renewal = undefined; });
    }, 30_000);
    await secureDirectory(location);
    if (job.reviewed.action === 'launch' ? Boolean(active) : !active || active.bundle.pin.digest !== job.expected?.digest) {
      throw new Error('Local installation no longer matches the reviewed release');
    }
    if (active && !await verifyLocal(location, project, active, fence.signal)) throw new Error('Reconcile the original services before applying');
    const bundle = await fetchSpokeBundle(job.reviewed.installer, settings, contract);
    const next: LocalRecord = { bundle, installerDigest: job.reviewed.installer.installerDigest,
      profileDigest: job.reviewed.installer.profileDigest, origins: job.reviewed.origins };
    await jsonFile(attemptFile, { jobId: job.id, stage: 'preparing', record: next });
    const secrets = await localSpokeSecrets(location, job.reviewed.action === 'launch');
    // Verify the rollback archive before capturing or stopping any running service.
    if (job.reviewed.action === 'rollback' && !job.reviewed.recoveryPoint) throw new Error('Missing rollback recovery point');
    fence.signal.throwIfAborted();
    await jsonFile(attemptFile, { jobId: job.id, stage: 'writing', record: next });
    if (active) next.checkpoint = await captureCheckpoint(location, project, job.reviewed.placement.placementId, active.bundle, fence.signal);
    await jsonFile(attemptFile, { jobId: job.id, stage: 'writing', record: next });
    if (job.reviewed.action === 'rollback' && job.reviewed.recoveryPoint) {
      await restoreCheckpoint(location, project, job.reviewed.placement.placementId, job.reviewed.recoveryPoint, bundle, fence.signal);
    }
    fence.signal.throwIfAborted();
    await jsonFile(join(location, 'compose.json'), serverCompose(bundle, job, settings, secrets));
    await composeCommand(location, project, ['up', '-d', '--pull', 'missing', '--no-build', '--wait', '--wait-timeout', '240'], fence.signal);
    Object.assign(destinations, await localDestinations(location, project, next, fence.signal));
    for (let checks = 0; checks < 30; checks++) {
      if (await verifyLocal(location, project, next, fence.signal)) {
        await jsonFile(activeFile, next);
        await stopRenewals();
        fence.signal.throwIfAborted();
        await report('succeeded', { observed: observed(job, next), ...(next.checkpoint ? { recoveryPoint: next.checkpoint } : {}) });
        await unlink(attemptFile);
        return;
      }
      await delay(5000, undefined, { signal: fence.signal });
    }
    throw new Error('The deployed services did not verify');
  } catch {
    await stopRenewals();
    if (started && !fence.signal.aborted) await report('failed', { failure: 'provider_state_uncertain' }).catch(() => {});
    // Keep the private local journal for reconciliation and omit potentially sensitive provider errors.
    console.error('Server job needs reconciliation: ' + job.id);
  } finally { await stopRenewals(); }
}

async function envelope(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    if ((size += bytes.length) > 131072) throw new Error('Job is too large');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function startServerEngine(settings: ServerConfig, contract: SpecDocument) {
  await secureDirectory(paths.engine);
  const destinations: Destinations = Object.create(null);
  for (const id of await readdir(paths.engine)) {
    if (!/^[a-f0-9-]{36}$/.test(id)) continue;
    const directory = join(paths.engine, id);
    const record = await readRecord<LocalRecord>(join(directory, 'active.json'));
    if (record) Object.assign(destinations, await localDestinations(directory, projectName(id), record).catch(() => ({})));
  }
  const ingress = await openIngress(settings, destinations);
  let work: Promise<unknown> | undefined;
  await unlink(paths.socket).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const server = createServer({ requestTimeout: 12000, maxHeaderSize: 4096 }, async (request, response) => {
    try {
      if (request.url === '/health' && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(await hostPreflight(settings, paths.engine)));
      } else if (request.url === '/job' && request.method === 'POST') {
        if (work) { response.writeHead(409).end(); return; }
        const identity = await readIdentity();
        const job = eligibleJob(contract, settings, identity, await envelope(request));
        if (!job || !identity.runnerId || !identity.hubId || !identity.teamId || work) { response.writeHead(403).end(); return; }
        work = runJob(job, settings, contract, { runnerId: identity.runnerId, hubId: identity.hubId,
          teamId: identity.teamId, privateKey: identity.privateKey }, destinations).finally(() => { work = undefined; });
        response.writeHead(202).end();
      } else response.writeHead(404).end();
    } catch { response.writeHead(422).end(); }
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(paths.socket, resolve));
  await chmod(paths.socket, 0o660);
  let tlsReload = Promise.resolve();
  process.on('SIGHUP', () => {
    tlsReload = tlsReload.then(async () => {
      const configured = await loadConfiguration();
      if (configured.domain !== settings.domain) throw new Error('Server workspace suffix changed.');
      if (await ingress.reload(configured)) console.log('The Server HTTPS listener loaded its updated TLS configuration.');
      settings.certificate = configured.certificate;
      settings.certificateKey = configured.certificateKey;
    }).catch(() => console.error('Server HTTPS reload failed. Check the private listen address and certificate files.'));
  });
}
