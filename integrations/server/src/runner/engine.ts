import { lookup } from 'node:dns/promises';
import { listenRunnerDiagnostics, listWorkspaceJobs, readWorkspaceJob, recordWorkspaceJob, workspaceJobFailure,
  type LocalJob, type WorkspaceJob } from './diagnostics.ts';
import { fleetAppHostname } from '../fleet/app-recipe.ts';
import { listRetainedFleetJobs, readActiveFleetApps } from './app-execution.ts';
import type { FleetUpdaterState } from './fleet-update.ts';
import { runFleetAppWork, selectFleetAppWork } from './fleet-app-work.ts';
import { localFleetPeer } from './local-fleet-peer.ts';
import { gatewayMaterial, gatewayStatus } from './gateway-supervisor.ts';
import { composeServerProxy, verifyFleetAppIngress } from './compose-proxy.ts';
import { createServer, type IncomingMessage } from 'node:http';
import { chmod, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import { runnerDocumentDigest, verifyFabricAssignment, verifyRunnerJob, workspaceBootstrapAccess } from '../fleet/server-runner-wire.ts';
import { captureCheckpoint, prepareCheckpointRestore } from './checkpoints.ts';
import { applyWorkspaceCompose, composeCommand, fetchSpokeBundle, localSpokeSecrets, prepareWorkspaceBootstrap,
  retireWorkspaceBootstrap, projectName, serverCompose, workspaceVaultRun, type Bundle } from './compose.ts';
import { jsonFile, loadConfiguration, loadManagedEngineConfiguration, paths, readIdentity, secureDirectory, type ManagedEngineConfig, type ServerConfig } from './config.ts';
import { runnerHttp, type Model } from './http.ts';
import { openIngress, type Destinations } from './ingress.ts';
import { docker, execute, hostPreflight } from './preflight.ts';

type Job = Model['ServerRunnerJob'];
type Report = Model['ServerRunnerJobReport'];
type LocalRecord = { spokeId?: string; bundle: Bundle; installerDigest: string; profileDigest: string; origins: Model['ServerSpokeOrigins'];
  checkpoint?: Model['ServerRunnerRecoveryPoint'] };
type Attempt = { jobId: string; stage: 'preparing' | 'writing'; record: LocalRecord; vaultRun?: string };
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

async function verifyLocal(directory: string, project: string, record: LocalRecord, signal: AbortSignal, localOnly = false) {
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
    const local = localOnly ? await localDestinations(directory, project, record, signal) : undefined;
    const probe = (origin: string, path: string) => {
      const hostname = new URL(origin).hostname;
      return fetch((local ? 'http://127.0.0.1:' + local[hostname] : origin) + path, {
        ...(local ? { headers: { host: hostname, 'x-forwarded-host': hostname, 'x-forwarded-proto': 'https', 'x-forwarded-port': '443' } } : {}),
        redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      });
    };
    const checks = await Promise.all(targets(record.origins).map(async ({ origin, service, health }) => {
      const result = await probe(origin, health);
      return result.ok || service === 'worker' && result.status === 401;
    }));
    if (!checks.every(Boolean)) return false;
    const version = await probe(record.origins.api, '/version');
    if (!version.ok || version.headers.get('x-platfolio-plugin-profile') !== record.profileDigest) return false;
    const running = await version.json() as { installationRole?: string; commit?: string };
    if (running.installationRole !== 'private' || running.commit !== record.bundle.pin.sourceCommit) return false;
    const system = await probe(record.origins.api, '/api/v2/system');
    if (!system.ok) return false;
    const gateway = await system.json() as { role?: string; origin?: string };
    return gateway.role === 'spoke' && gateway.origin === record.origins.site;
  } catch { return false; }
}

function observed(job: Job, record: LocalRecord) {
  return { placementId: job.reviewed.placement.placementId, installerDigest: record.installerDigest, profileDigest: record.profileDigest,
    services: { site: 'passed', api: 'passed', identity: 'passed', registry: 'passed' } } satisfies NonNullable<Report['observed']>;
}

function eligibleJob(contract: SpecDocument, settings: ServerConfig, identity: Pick<RunnerIdentity, 'runnerId' | 'hubId' | 'teamId'>, signed: string, workspaceDomain?: string) {
  const value = verifyRunnerJob(signed, settings.jobKey);
  if (!validateAgainst(contract, { $ref: '#/components/schemas/ServerRunnerJob' }, value).ok) return;
  const job = value as Job;
  const placement = job.reviewed.placement;
  const origins = Object.values(job.reviewed.origins);
  const domain = job.reviewed.installer.provenance ? workspaceDomain : settings.domain;
  if (!domain) return;
  if (job.runnerId !== identity.runnerId || placement.runnerId !== identity.runnerId || job.scope.hubId !== identity.hubId ||
      job.scope.teamId !== identity.teamId || Date.parse(job.lease.expiresAt) <= Date.now() ||
      Date.parse(job.issuedAt) > Date.now() + 5000 || !/^[a-f0-9-]{36}$/.test(placement.placementId) ||
      new Set(origins).size !== origins.length || origins.some(origin => {
        const url = new URL(origin);
        return url.origin !== origin || url.protocol !== 'https:' || url.port || !url.hostname.endsWith('.' + domain);
      })) return;
  return job;
}

export async function runWorkspaceJob(job: Job, settings: ServerConfig, contract: SpecDocument,
  http: ReturnType<typeof runnerHttp>, destinations: Destinations, refreshProxy?: () => Promise<unknown>, root = paths.engine) {
  const location = join(root, job.reviewed.placement.placementId);
  const project = projectName(job.reviewed.placement.placementId);
  const activeFile = join(location, 'active.json');
  const attemptFile = join(location, 'attempt.json');
  const active = await readRecord<LocalRecord>(activeFile);
  const previous = await readRecord<Attempt>(attemptFile);
  const fence = new AbortController();
  let sequence = 0;
  let renewal: Promise<unknown> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let started = false;
  let phase: WorkspaceJob['phase'] = 'prepare';
  async function vaultKeptRunning(expected: string | undefined) {
    return expected === undefined || await workspaceVaultRun(location, project, fence.signal).catch(() => undefined) === expected;
  }
  const savedJob = job.lease.mode === 'reconcile' ? await readWorkspaceJob(location).catch(() => undefined) : undefined;
  const priorFailure = savedJob?.id === job.operationId ? savedJob : undefined;
  function saveJob(state: WorkspaceJob['state'], blocker?: WorkspaceJob['blocker'], reportedPhase = phase) {
    return recordWorkspaceJob(location, { kind: 'workspace', id: job.operationId, installationId: job.scope.hubId,
      teamId: job.scope.teamId, placementId: job.reviewed.placement.placementId, state, phase: reportedPhase,
      observedAt: new Date().toISOString(), ...(blocker ? { blocker } : {}) }).catch(() => {
      console.error('Workspace diagnostics could not be saved: ' + job.operationId);
    });
  }
  let reports = Promise.resolve();
  function report(phase: Report['phase'], extra?: Partial<Report>) {
    const pending = reports.then(async () => {
      const event = { leaseRevision: job.lease.revision, sequence: ++sequence, phase, ...extra };
      const result = await http<Model['ServerRunnerProgressReceipt']>('reportServerRunnerJob', 'jobs/' + encodeURIComponent(job.id) + '/progress', 'POST',
        { input: event, requestKey: job.id + ':' + job.lease.revision + ':' + sequence });
      if (!result || result.sequence !== sequence) throw new Error('Runner lease was not acknowledged');
      return result;
    });
    reports = pending.then(() => undefined, () => undefined);
    return pending;
  }
  async function stopRenewals() {
    if (timer) clearInterval(timer);
    timer = undefined;
    await renewal;
  }
  try {
    if (job.lease.mode === 'reconcile') {
      phase = 'reconcile';
      const record = active?.installerDigest === job.reviewed.installer.installerDigest ? active : previous?.jobId === job.id ? previous.record : undefined;
      if (record) Object.assign(destinations, await localDestinations(location, project, record, fence.signal).catch(() => ({})));
      const attested = Boolean(job.reviewed.installer.provenance);
      const vaultRun = previous?.jobId === job.id ? previous.vaultRun : undefined;
      if (attested && record?.installerDigest === job.reviewed.installer.installerDigest &&
          await verifyLocal(location, project, record, fence.signal, true) && await vaultKeptRunning(vaultRun)) {
        await refreshProxy?.();
        await report('verifying', { observed: observed(job, record) });
      }
      const verifyCandidate = async () => {
        if (!record || record.installerDigest !== job.reviewed.installer.installerDigest) return false;
        const deadline = Date.parse(job.lease.expiresAt) - 10_000;
        do {
          if (!await vaultKeptRunning(vaultRun)) return false;
          if (await verifyLocal(location, project, record, fence.signal) && await vaultKeptRunning(vaultRun)) return true;
          if (!attested || Date.now() + 5000 >= deadline) return false;
          await delay(5000, undefined, { signal: fence.signal });
        } while (Date.now() < deadline);
        return false;
      };
      if (record && await verifyCandidate()) {
        await jsonFile(activeFile, record);
        await report('reconciled', { reconciled: 'candidate_release', observed: observed(job, record),
          ...(record.checkpoint ? { recoveryPoint: record.checkpoint } : {}) });
        await saveJob('retained', undefined, 'complete');
      } else {
        const untouched = !previous || previous.jobId !== job.id || previous.stage === 'preparing';
        const expected = active && active.bundle.release === job.expected?.releaseId && await verifyLocal(location, project, active, fence.signal);
        const reconciled = untouched && expected ? 'expected_release' :
          untouched && !active && job.reviewed.action === 'launch' ? 'no_effect' : 'uncertain';
        await report('reconciled', { reconciled,
          ...(untouched && expected && active ? { observed: observed(job, active) } : {}) });
        if (previous || savedJob) {
          if (reconciled === 'uncertain') {
            await saveJob('blocked', priorFailure?.blocker ?? 'workspace_reconciliation_pending', priorFailure?.phase);
          } else await saveJob('retained');
        }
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
    phase = 'installer';
    await saveJob('applying');
    const bundle = await fetchSpokeBundle(job.reviewed.installer, settings, contract);
    const next: LocalRecord = { spokeId: job.spokeId, bundle, installerDigest: job.reviewed.installer.installerDigest,
      profileDigest: job.reviewed.installer.profileDigest, origins: job.reviewed.origins };
    phase = 'prepare';
    await saveJob('applying');
    await jsonFile(attemptFile, { jobId: job.id, stage: 'preparing', record: next });
    const secrets = await localSpokeSecrets(location, job.reviewed.action === 'launch');
    const bootstrap = await prepareWorkspaceBootstrap(location, secrets);
    const imagesKeepVault = active?.bundle.images.openbao === bundle.images.openbao;
    let restore: Awaited<ReturnType<typeof prepareCheckpointRestore>> | undefined;
    if (job.reviewed.action === 'rollback') {
      if (!job.reviewed.recoveryPoint) throw new Error('Missing rollback recovery point');
      restore = await prepareCheckpointRestore(location, project, job.reviewed.placement.placementId,
        job.reviewed.recoveryPoint, bundle, fence.signal);
      if (restore.retainVault && !imagesKeepVault) throw new Error('The recovery point requires an unchanged Vault image');
    }
    const retainVault = Boolean(active && imagesKeepVault && (restore?.retainVault ?? true));
    const vaultRun = retainVault ? await workspaceVaultRun(location, project, fence.signal) : undefined;
    fence.signal.throwIfAborted();
    const writing: Attempt = { jobId: job.id, stage: 'writing', record: next, ...(vaultRun ? { vaultRun } : {}) };
    await jsonFile(attemptFile, writing);
    if (active) next.checkpoint = await captureCheckpoint(location, project, job.reviewed.placement.placementId,
      active.bundle, retainVault, fence.signal);
    await jsonFile(attemptFile, writing);
    await restore?.apply();
    fence.signal.throwIfAborted();
    await jsonFile(join(location, 'compose.json'), serverCompose(bundle, job, settings, secrets, bootstrap));
    phase = 'compose';
    await saveJob('applying');
    await applyWorkspaceCompose(location, project, retainVault, fence.signal);
    phase = 'verify';
    await saveJob('applying');
    Object.assign(destinations, await localDestinations(location, project, next, fence.signal));
    await refreshProxy?.();
    let backendReady = !job.reviewed.installer.provenance;
    for (let checks = 0; checks < 30; checks++) {
      if (!await vaultKeptRunning(vaultRun)) throw new Error('The workspace Vault restarted during the update');
      if (!backendReady && await verifyLocal(location, project, next, fence.signal, true)) {
        await report('verifying', { observed: observed(job, next) });
        backendReady = true;
      }
      if (backendReady && await verifyLocal(location, project, next, fence.signal)) {
        if (!await vaultKeptRunning(vaultRun)) throw new Error('The workspace Vault restarted during verification');
        await jsonFile(activeFile, next);
        await stopRenewals();
        fence.signal.throwIfAborted();
        await report('succeeded', { observed: observed(job, next), ...(next.checkpoint ? { recoveryPoint: next.checkpoint } : {}) });
        await saveJob('retained', undefined, 'complete');
        await unlink(attemptFile);
        return;
      }
      await delay(5000, undefined, { signal: fence.signal });
    }
    throw new Error('The deployed services did not verify');
  } catch (error) {
    await stopRenewals();
    if (started && !fence.signal.aborted) await report('failed', { failure: 'provider_state_uncertain' }).catch(() => {});
    if (started || savedJob || previous) await saveJob('blocked', priorFailure?.blocker ?? workspaceJobFailure(phase, error),
      priorFailure?.blocker ? priorFailure.phase : phase);
    // Keep the private local journal for reconciliation and omit potentially sensitive provider errors.
    console.error('Server job needs reconciliation: ' + job.id);
  } finally { await stopRenewals(); }

}

async function envelope(request: IncomingMessage, limit = 131072) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    if ((size += bytes.length) > limit) throw new Error('Runner request is too large');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function restoreDestinations() {
  await secureDirectory(paths.engine);
  const destinations: Destinations = Object.create(null);
  for (const id of await readdir(paths.engine)) {
    if (!/^[a-f0-9-]{36}$/.test(id)) continue;
    const directory = join(paths.engine, id);
    const record = await readRecord<LocalRecord>(join(directory, 'active.json'));
    if (record) Object.assign(destinations, await localDestinations(directory, projectName(id), record).catch(() => ({})));
  }
  return destinations;
}

async function observeWorkspaceOwnerSetup() {
  const entries = (await readdir(paths.engine)).filter(id => /^[a-f0-9-]{36}$/.test(id)).sort().slice(0, 100);
  const signal = AbortSignal.timeout(8000);
  const observed = await Promise.all(entries.map(async placementId => {
    try {
      const directory = join(paths.engine, placementId);
      const record = await readRecord<LocalRecord>(join(directory, 'active.json'));
      if (!record?.spokeId) return;
      const binding = await composeCommand(directory, projectName(placementId), ['port', 'api', '8080'], signal);
      if (!/^127\.0\.0\.1:[0-9]{1,5}$/.test(binding)) return;
      const { hostname } = new URL(record.origins.api);
      const local = 'http://' + binding;
      const headers = { host: hostname, 'x-forwarded-host': hostname, 'x-forwarded-proto': 'https', 'x-forwarded-port': '443' };
      const status = await fetch(local + '/api/v1/setup', { headers, redirect: 'error', signal });
      if (!status.ok) return;
      const { temporaryPasswordActive, smtpRequired } = await status.json() as {
        temporaryPasswordActive?: unknown; smtpRequired?: unknown;
      };
      if (smtpRequired !== true || typeof temporaryPasswordActive !== 'boolean') return;
      if (temporaryPasswordActive) {
        // An older spoke may expose setup status before it supports browser tickets.
        // An empty exchange has no side effects and proves the route is mounted.
        const exchange = await fetch(local + '/api/v2/setup/server-owner/exchange', { method: 'POST', body: '{}',
          headers: { ...headers, Origin: record.origins.site, 'Content-Type': 'application/json' }, redirect: 'error', signal });
        if (exchange.status !== 400) return;
        await exchange.body?.cancel();
      }
      const setup = await readRecord<{ session: string }>(join(directory, 'secrets.json'));
      const report = setup && await fetch(local + '/internal/server-owner-setup/credentials', {
        headers: { ...headers, Authorization: 'Bearer ' + setup.session }, redirect: 'error', signal,
      }).catch(() => undefined);
      const credentialAccess = report?.ok ? workspaceBootstrapAccess.safeParse(await report.json()).data : undefined;
      if (credentialAccess) await retireWorkspaceBootstrap(directory, credentialAccess).catch(() => undefined);
      return { placementId, spokeId: record.spokeId, observedAt: new Date().toISOString(),
        state: temporaryPasswordActive ? 'temporary_credential_active' : 'complete',
        ...(credentialAccess ? { credentialAccess } : {}) } satisfies Model['ServerWorkspaceOwnerSetupObservation'];
    } catch { return; }
  }));
  return observed.filter(evidence => evidence !== undefined);
}

type SelectedJob = { job: Job; http: ReturnType<typeof runnerHttp> };

async function listenEngine(settings: ServerConfig, contract: SpecDocument, destinations: Destinations,
  select: (input: string) => Promise<SelectedJob | undefined>, legacyHealth = false,
  proxy?: { refresh: () => Promise<unknown>; read: () => Model['SharedServerFleetProxyObservation'] | undefined;
    peer?: () => Promise<Model['SharedServerFleetPeer']>; routes?: (envelope: string) => Promise<void>;
    app?: (input: string) => { run: () => Promise<void>; job: LocalJob } | undefined }) {
  let work: Promise<unknown> | undefined;
  let active: LocalJob | undefined;
  function finished() { work = undefined; active = undefined; }
  await unlink(paths.socket).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const server = createServer({ requestTimeout: 12000, maxHeaderSize: 4096 }, async (request, response) => {
    try {
      if (legacyHealth && request.url === '/health' && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(await hostPreflight(settings, paths.engine)));
      } else if (proxy && request.url === '/installed-release' && request.method === 'GET') {
        const installed = (await readRecord<FleetUpdaterState>(join(paths.updater, 'state.json')))?.installed;
        if (!installed) response.writeHead(404).end();
        else response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(installed));
      } else if (proxy && request.url === '/active' && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ busy: Boolean(work) }));
      } else if (request.url === '/destinations' && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(destinations));
      } else if (proxy && request.url === '/proxy' && request.method === 'POST') {
        await envelope(request);
        await proxy.refresh();
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(proxy.read()));
      } else if (proxy && request.url === '/workspace-owner-setup' && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(await observeWorkspaceOwnerSetup()));
      } else if (proxy?.peer && request.url === '/peer' && request.method === 'GET') {
        const peer = await proxy.peer();
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(peer));
      } else if (proxy?.routes && request.url === '/routes' && request.method === 'POST') {
        await proxy.routes(await envelope(request, 262144));
        response.writeHead(204).end();
      } else if (proxy && request.url === '/proxy' && request.method === 'GET') {
        const status = proxy.read();
        if (!status) response.writeHead(404).end();
        else response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(status));
      } else if (proxy?.app && request.url === '/fleet-app' && request.method === 'POST') {
        if (work) { response.writeHead(409).end(); return; }
        const candidate = proxy.app(await envelope(request));
        if (!candidate || work) { response.writeHead(403).end(); return; }
        active = candidate.job;
        work = candidate.run().finally(finished);
        response.writeHead(202).end();
      } else if (request.url === '/job' && request.method === 'POST') {
        if (work) { response.writeHead(409).end(); return; }
        const selected = await select(await envelope(request));
        if (!selected || work) { response.writeHead(403).end(); return; }
        active = { id: selected.job.operationId, installationId: selected.job.scope.hubId, teamId: selected.job.scope.teamId,
          placementId: selected.job.reviewed.placement.placementId, state: 'applying' };
        work = runWorkspaceJob(selected.job, settings, contract, selected.http, destinations, proxy?.refresh).finally(finished);
        response.writeHead(202).end();
      } else response.writeHead(404).end();
    } catch { response.writeHead(422).end(); }
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(paths.socket, resolve));
  await chmod(paths.socket, 0o660);
  return () => active;
}

export async function startServerEngine(settings: ServerConfig, contract: SpecDocument) {
  const destinations = await restoreDestinations();
  const ingress = await openIngress(settings, destinations);
  await listenEngine(settings, contract, destinations, async input => {
    const identity = await readIdentity();
    const job = eligibleJob(contract, settings, identity, input);
    if (!job || !identity.runnerId || !identity.hubId || !identity.teamId) return;
    const http = runnerHttp(settings.api, contract, { runnerId: identity.runnerId, hubId: identity.hubId,
      teamId: identity.teamId, privateKey: identity.privateKey });
    return { job, http };
  }, true);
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

export function managedWorkspaceJob(contract: SpecDocument, config: ManagedEngineConfig, input: string, workspaceDomain?: string): SelectedJob | undefined {
  const { assignment: signedAssignment, job: signedJob } = JSON.parse(input) as { assignment?: string; job?: string };
  if (typeof signedJob !== 'string') return;
  const { settings, installationId } = config;
  if (config.scopeRole === 'spoke') return;
  const value = verifyRunnerJob(signedJob, settings.jobKey);
  if (!validateAgainst(contract, { $ref: '#/components/schemas/ServerRunnerJob' }, value).ok) return;
  const { runnerId } = value as Job;
  const job = eligibleJob(contract, settings, { runnerId, hubId: installationId, teamId: settings.teamId }, signedJob, workspaceDomain);
  if (!job) return;
  if (typeof signedAssignment === 'string') {
    const payload = verifyFabricAssignment(signedAssignment, settings.jobKey);
    if (!validateAgainst(contract, { $ref: '#/components/schemas/ServerFabricAssignment' }, payload).ok) return;
    const assignment = payload as Model['ServerFabricAssignment'];
    if (assignment.scope.installationRole !== 'hub' || assignment.scope.installationId !== installationId ||
        assignment.scope.teamId !== settings.teamId || assignment.subject.kind !== 'workspace' || assignment.runnerId !== runnerId ||
        job.id !== (job.reviewed.action === 'launch' ? assignment.placementId : assignment.operationId) ||
        job.operationId !== assignment.operationId || job.planDigest !== assignment.planDigest ||
        job.reviewed.bindingRevision !== assignment.bindingRevision || job.reviewed.placement.placementId !== assignment.placementId ||
        job.lease.mode !== assignment.mode || Date.parse(job.lease.expiresAt) > Date.parse(assignment.expiresAt) ||
        job.reviewed.installer.packageReleaseId !== assignment.subject.packageReleaseId ||
        runnerDocumentDigest(job.reviewed.installer.pin) !== runnerDocumentDigest(assignment.pin)) return;
  } else if (signedAssignment !== undefined || job.reviewed.action === 'launch' || config.fleetId || !job.expected) return;
  const receipt = { scope: { installationRole: 'hub' as const, installationId, teamId: settings.teamId }, targetId: config.targetId, runnerId,
    installProfileDigest: config.installProfileDigest };
  return { job, http: runnerHttp(settings.api, contract, { receipt, privateKey: config.privateKey }) };
}

export async function startManagedServerEngine(contract: SpecDocument) {
  const config = await loadManagedEngineConfiguration();
  const destinations = await restoreDestinations();
  const { fleetId, runnerId, bindingRevision } = config;
  const apps = join(paths.engine, 'apps');
  function appDestination(recipe: Model['SharedServerFleetAppRecipe'], ports: Record<string, number>) {
    const service = recipe.services.find(candidate => candidate.privatePort);
    if (!service) return;
    const port = ports[service.name];
    if (!port) throw new Error('The reviewed app ingress did not bind');
    const host = fleetAppHostname(recipe.scope, recipe.appId, recipe.environment, recipe.appIngressDomain ?? config.settings.domain);
    destinations[host] = port;
    return { host, port, healthPath: service.healthPath ?? '/' };
  }
  const peer = fleetId && runnerId && bindingRevision
    ? await localFleetPeer(contract, { ...config, fleetId, runnerId, bindingRevision }) : undefined;
  let current = await peer?.current();
  let applying: Promise<unknown> = Promise.resolve();
  let observation: Model['SharedServerFleetProxyObservation'] | undefined;
  let gateway: Awaited<ReturnType<typeof gatewayStatus>>;
  let projectedGateway: string | undefined;
  function gatewayPin(workspace = current?.configuration.workspaceIngress) {
    return workspace?.floating && gateway?.revision === workspace.revision
      ? runnerDocumentDigest([gateway.revision, gateway.material?.cert]) : undefined;
  }
  function queue(action: () => Promise<unknown>) {
    const running = applying.then(action);
    applying = running.catch(() => undefined);
    return running;
  }
  async function refresh(next = current) {
    const workspace = next?.configuration.workspaceIngress;
    const directory = workspace && join('/var/lib/platfolio-server-runner', 'fleet-ingress-' + workspace.revision);
    const tls = workspace?.role === 'gateway' && directory ? { domain: workspace.workspaceDomain,
      certificate: join(directory, 'listener-certificate.pem'), certificateKey: join(directory, 'listener-key.pem') } : undefined;
    const floating = workspace?.floating && workspace.role === 'gateway';
    gateway = await gatewayStatus();
    const fleetGatewayPin = gatewayPin(workspace);
    const material = floating ? gatewayMaterial(gateway, workspace) : undefined;
    // The gateway forwards the fenced VIP to the private listener. Keeping
    // Caddy's listener stable lets a legacy engine start with the same config.
    const { workspaceHttps, ...healthy } = await composeServerProxy(paths.engine, config.settings,
      Object.entries(destinations).map(([host, port]) => ({ host, port })), undefined, undefined, next?.material,
      workspace ? { domain: workspace.workspaceDomain, role: workspace.role, ...(tls ? { tls } : {}),
        ...(material ? { material } : {}) } : undefined).catch(error => {
        if (observation) observation = { ...observation, state: 'retained_previous',
          firstBlocker: { code: 'verification_required', message: 'The current proxy failed configuration or HTTPS readback.' } };
        throw error;
      });
    const workspaceGateway = workspace?.role === 'gateway' ? workspace : undefined;
    let dns = false;
    if (!floating && workspaceGateway) {
      dns = await Promise.race([
        lookup('platfolio-check.' + workspaceGateway.workspaceDomain, { all: true }).then(records =>
          records.length > 0 && records.every(record => record.address === config.settings.listenAddress), () => false),
        delay(3500, false),
      ]);
    }
    observation = { ...healthy, ...(workspaceGateway ? { workspaceIngress: { revision: workspaceGateway.revision,
      dns: dns ? 'verified' : 'pending', https: workspaceHttps ? 'verified' : 'pending' } } : {}) };
    projectedGateway = fleetGatewayPin;
  }
  function readProxy() {
    const verified = gateway?.observation;
    return observation && verified && observation.workspaceIngress?.revision === verified.revision ?
      { ...observation, workspaceIngress: verified } : observation;
  }
  const proxy = fleetId ? {
    read: readProxy,
    refresh: () => queue(async () => {
      for (const { recipe, ports } of await readActiveFleetApps(apps)) appDestination(recipe, ports);
      await refresh();
    }),
    ...(runnerId && bindingRevision ? { app: (input: string) => {
      const parsed = JSON.parse(input) as { signedAssignment?: string; observation?: unknown };
      if (!parsed.signedAssignment ||
          !validateAgainst(contract, { $ref: '#/components/schemas/SharedServerFleetObservation' }, parsed.observation).ok) return;
      const binding = { fleetId, runnerId, bindingRevision };
      const lease = selectFleetAppWork(contract, binding, config.settings.jobKey, parsed.signedAssignment);
      const initial = parsed.observation as Model['SharedServerFleetObservation'];
      if (!lease || initial.bindingRevision !== bindingRevision) return;
      const job: LocalJob = { id: lease.operationId, installationId: lease.scope.installationId, teamId: lease.scope.teamId,
        placementId: lease.placementId, state: 'applying' };
      return { job, run: () => runFleetAppWork(contract, binding, { lease, initial, api: config.settings.api, issuerKey: config.settings.jobKey,
        privateKey: config.privateKey, proxy: readProxy, root: apps,
        async withdrawIngress(recipe) {
          if (!recipe.services.some(service => service.privatePort)) return;
          const hostname = fleetAppHostname(recipe.scope, recipe.appId, recipe.environment, recipe.appIngressDomain ?? config.settings.domain);
          await queue(async () => {
            delete destinations[hostname];
            await refresh();
          });
        },
        async applyIngress(recipe, ports) {
          if (recipe.appIngressDomain && current?.configuration.workspaceIngress?.workspaceDomain !== recipe.appIngressDomain) {
            throw new Error('The approved shared app domain is unavailable on this runner');
          }
          const target = appDestination(recipe, ports);
          if (!target) return;
          await queue(async () => {
            try {
              await refresh();
              if (recipe.appIngressDomain) {
                const result = await fetch('http://127.0.0.1:' + target.port + target.healthPath,
                  { headers: { host: target.host }, redirect: 'error', signal: AbortSignal.timeout(5000) });
                await result.body?.cancel();
                if (!result.ok) throw new Error('The shared fleet app backend is unhealthy');
              } else {
                await verifyFleetAppIngress(config.settings, target.host, target.healthPath);
              }
            } catch (error) {
              delete destinations[target.host];
              await refresh().catch(() => undefined);
              throw error;
            }
          });
        } }) };
    } } : {}),
    ...(peer ? { peer: peer.peer, routes: async (envelope: string) => {
      await queue(async () => {
        const candidate = await peer.validate(envelope, current ? current.configuration : undefined);
        if (!candidate) throw new Error('The Server peer configuration failed verification');
        if (current && current.configuration.revision === candidate.configuration.revision) return;
        await refresh(candidate);
        await peer.publish(envelope);
        current = candidate;
      });
    } } : {}),
  } : undefined;
  const activeJob = await listenEngine(config.settings, contract, destinations, async input => managedWorkspaceJob(contract, config, input, current?.configuration.workspaceIngress?.workspaceDomain), false, proxy);
  await listenRunnerDiagnostics({ installationId: config.installationId, role: config.scopeRole ?? 'hub', teamId: config.settings.teamId,
    api: config.settings.api, site: config.settings.hub, ...(runnerId ? { runnerId } : {}), ...(fleetId ? { fleetId } : {}) },
  readProxy, async () => {
    const active = activeJob();
    const [workspaces, appsJobs] = await Promise.all([listWorkspaceJobs(paths.engine), listRetainedFleetJobs(apps)]);
    const jobs = [...workspaces, ...appsJobs];
    return active && !jobs.some(job => job.id === active.id) ? [active, ...jobs] : jobs;
  }).catch(() => console.error('The read-only runner diagnostics channel is unavailable'));
  if (proxy) {
    const restore = () => void proxy.refresh().catch(() => undefined);
    restore();
    setInterval(restore, 45_000).unref();
    // Address ownership may change while the engine is between route updates.
    // Read the independent gateway without restarting it or touching Caddy if unchanged.
    let observing = false;
    setInterval(async () => {
      if (observing) return;
      observing = true;
      try {
        gateway = await gatewayStatus();
        if (gatewayPin() !== projectedGateway) await proxy.refresh();
      } catch { /* The next check will reconcile the current signed routes. */ }
      finally { observing = false; }
    }, 500).unref();
  }
}
