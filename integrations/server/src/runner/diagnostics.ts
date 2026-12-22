import { createServer, request } from 'node:http';
import { chmod, chown, lstat, mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { jsonFile, paths } from './config.ts';
import { execute, runnerVersion } from './preflight.ts';
import type { FleetUpdaterState } from './fleet-update.ts';

const socketDirectory = '/run/platfolio-server-cli';
const socket = join(socketDirectory, 'diagnostics.sock');
const observationPath = '/var/lib/platfolio-server-runner/diagnostics.json';
const maxPayload = 262144;

type Heartbeat = Pick<Model['ServerRunnerProfileHeartbeat'], 'tls' | 'preflight' | 'capacity'>;
export const workspaceJobBlockers = {
  installer_verification_failed: 'The runner could not fetch or verify the reviewed workspace installer.',
  workspace_preparation_failed: 'The runner could not prepare the local workspace files.',
  compose_output_limit: 'Docker Compose exceeded the runner’s output limit while applying the workspace.',
  compose_apply_failed: 'Docker Compose could not start or update the reviewed services.',
  workspace_verification_failed: 'The runner could not verify the workspace services and HTTPS routes.',
  workspace_reconciliation_pending: 'The runner is waiting to verify the existing placement.',
} as const;
type WorkspacePhase = 'installer' | 'prepare' | 'compose' | 'verify' | 'reconcile' | 'complete';
type WorkspaceJobBlocker = keyof typeof workspaceJobBlockers;
type JobIdentity = { id: string; installationId: string; teamId: string; placementId: string };
export type LocalJob = JobIdentity & { kind?: 'app'; state: 'applying' | 'retained' };
export type WorkspaceJob = JobIdentity & { kind: 'workspace'; state: 'applying' | 'retained' | 'blocked';
  phase: WorkspacePhase; observedAt: string;
  blocker?: WorkspaceJobBlocker };
type LocalCertificate = { hostname: string; state: Heartbeat['tls']['state']; checkedAt: string; validUntil?: string; fingerprint?: string };
type LocalObservation = { observedAt: string; state: Model['ServerRunnerProfileReceipt']['state']; hostname: string;
  checks: Heartbeat['preflight']; capacity: Heartbeat['capacity']; certificate: LocalCertificate };
type DiagnosticEvent = { observedAt: string; service: 'runner' | 'proxy' | 'updater'; code: string; operationId?: string };
type LocalOwner = { installationId: string; role: 'hub' | 'spoke'; teamId: string; api: string; site?: string; runnerId?: string; fleetId?: string };
export type RunnerDiagnostics = {
  owner: LocalOwner;
  runnerVersion: string;
  observed?: LocalObservation;
  proxy?: { state: Model['SharedServerFleetProxyObservation']['state']; observedAt: string; imageDigest: string };
  update?: { installedVersion: string; artifactDigest: string; state: string; desiredVersion?: string; assignmentId?: string;
    lastRollback?: FleetUpdaterState['lastRollback'] };
  jobs: (LocalJob | WorkspaceJob)[];
  events: DiagnosticEvent[];
};

export async function recordLocalRunnerObservation(hostname: string, heartbeat: Heartbeat, state: LocalObservation['state']) {
  const { tls, preflight, capacity } = heartbeat;
  const { checkedAt, validUntil, certificateFingerprint } = tls;
  await jsonFile(observationPath, { observedAt: checkedAt, state, hostname, checks: preflight, capacity,
    certificate: { hostname, state: tls.state, checkedAt, ...(validUntil ? { validUntil } : {}),
      ...(certificateFingerprint ? { fingerprint: certificateFingerprint } : {}) } } satisfies LocalObservation);
}

async function optionalJson<T>(path: string) {
  return readFile(path, 'utf8').then(value => JSON.parse(value) as T, error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
}

const workspaceJobFile = 'workspace-job.json';
const placementPattern = /^[a-f0-9-]{36}$/;

export async function recordWorkspaceJob(directory: string, job: WorkspaceJob) {
  await jsonFile(join(directory, workspaceJobFile), job);
}

export function readWorkspaceJob(directory: string) {
  return optionalJson<WorkspaceJob>(join(directory, workspaceJobFile));
}

/** The local observer receives the sanitized journal, never Compose files or raw command output. */
export async function listWorkspaceJobs(root: string) {
  const directories = await readdir(root, { withFileTypes: true });
  const jobs: WorkspaceJob[] = [];
  for (const directory of directories) {
    if (!directory.isDirectory() || !placementPattern.test(directory.name)) continue;
    const saved = await readWorkspaceJob(join(root, directory.name)).catch(() => undefined);
    if (!saved) continue;
    const { id, installationId, teamId, placementId, state, phase, observedAt, blocker } = saved;
    jobs.push({ id, installationId, teamId, placementId, state, kind: 'workspace', phase, observedAt,
      ...(blocker && Object.hasOwn(workspaceJobBlockers, blocker) ? { blocker } : {}) });
  }
  return jobs.sort((a, b) => b.observedAt.localeCompare(a.observedAt)).slice(0, 200);
}

export function workspaceJobFailure(phase: WorkspacePhase, error: unknown): WorkspaceJobBlocker {
  if (phase === 'compose') return (error as NodeJS.ErrnoException | undefined)?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
    ? 'compose_output_limit' : 'compose_apply_failed';
  if (phase === 'installer') return 'installer_verification_failed';
  if (phase === 'prepare') return 'workspace_preparation_failed';
  return phase === 'reconcile' ? 'workspace_reconciliation_pending' : 'workspace_verification_failed';
}

function updateSummary(state?: FleetUpdaterState): RunnerDiagnostics['update'] {
  if (!state) return;
  const target = state.intent?.assignment ?? state.outcome?.assignment;
  return { installedVersion: state.installed.release.version, artifactDigest: state.installed.native.artifactDigest,
    state: state.intent?.phase ?? state.outcome?.status ?? 'idle', ...(target ? { assignmentId: target.id,
      desiredVersion: target.desiredRelease.version } : {}),
    ...(state.lastRollback ? { lastRollback: state.lastRollback } : {}) };
}

export async function listenRunnerDiagnostics(owner: LocalOwner, readProxy: () => Model['SharedServerFleetProxyObservation'] | undefined,
  listJobs: () => Promise<RunnerDiagnostics['jobs']>) {
  const gid = Number((await execute('/usr/bin/getent', ['group', 'platfolio-runner-observer'], { timeout: 3000 })).stdout.split(':')[2]);
  if (!Number.isSafeInteger(gid) || gid <= 0) throw new Error('Runner observer group is unavailable');
  await mkdir(socketDirectory, { mode: 0o750, recursive: true });
  // systemd may already have created the directory.
  const folder = await lstat(socketDirectory);
  if (!folder.isDirectory() || folder.uid !== 0 || (folder.mode & 0o022) !== 0) throw new Error('Invalid diagnostics directory');
  await chown(socketDirectory, 0, gid);
  await chmod(socketDirectory, 0o750);
  await unlink(socket).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const events: DiagnosticEvent[] = [];
  const lastCode = new Map<DiagnosticEvent['service'], string>();
  const collect = (service: DiagnosticEvent['service'], code: string, observedAt: string) => {
    if (lastCode.get(service) === code) return;
    lastCode.set(service, code);
    events.push({ service, code, observedAt });
    if (events.length > 200) events.shift();
  };
  async function snapshot(includeJobs: boolean): Promise<RunnerDiagnostics> {
    const [observed, updater, jobs] = await Promise.all([
      optionalJson<LocalObservation>(observationPath), optionalJson<FleetUpdaterState>(join(paths.updater, 'state.json')), includeJobs ? listJobs() : Promise.resolve([]),
    ]);
    const proxy = readProxy();
    const observedAt = new Date().toISOString();
    const update = updateSummary(updater);
    collect('runner', observed?.certificate.state === 'renewal_blocked' ? 'certificate_renewal_blocked' : observed?.state ?? 'awaiting_observation',
      observed?.observedAt ?? observedAt);
    collect('proxy', proxy?.state ?? 'awaiting_proxy', proxy?.observedAt ?? observedAt);
    collect('updater', update?.state ?? 'awaiting_update_state', observedAt);
    const jobEvents: DiagnosticEvent[] = jobs.flatMap(job => job.kind === 'workspace' && job.blocker ?
      [{ service: 'runner', code: job.blocker, observedAt: job.observedAt, operationId: job.id }] : []);
    const recent = [...events, ...jobEvents].sort((a, b) => a.observedAt.localeCompare(b.observedAt)).slice(-200);
    return { owner, runnerVersion, jobs, events: recent, ...(observed ? { observed } : {}), ...(update ? { update } : {}),
      ...(proxy ? { proxy: { state: proxy.state, observedAt: proxy.observedAt, imageDigest: proxy.imageDigest } } : {}) };
  }
  const server = createServer({ requestTimeout: 4000, maxHeaderSize: 2048 }, async (req, res) => {
    if (req.method !== 'GET' || req.url !== '/status') { res.writeHead(404).end(); return; }
    try {
      const body = JSON.stringify(await snapshot(true));
      if (Buffer.byteLength(body) > maxPayload) { res.writeHead(503).end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(body);
    } catch { res.writeHead(503).end(); }
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(socket, resolve));
  await chown(socket, 0, gid);
  await chmod(socket, 0o660);
  // Sample transitions even when no CLI session is attached.
  const timer = setInterval(() => void snapshot(false).catch(() => undefined), 15_000);
  timer.unref();
  server.once('close', () => clearInterval(timer));
}

export async function readRunnerDiagnostics(): Promise<RunnerDiagnostics> {
  const info = await lstat(socket);
  if (!info.isSocket() || info.uid !== 0 || info.mode & 0o007) throw new Error('The runner diagnostics socket is invalid');
  return new Promise((resolve, reject) => {
    const query = request({ socketPath: socket, path: '/status', method: 'GET', timeout: 4000 }, reply => {
      let body = '';
      reply.setEncoding('utf8');
      reply.on('data', chunk => { body += chunk; if (Buffer.byteLength(body) > maxPayload) query.destroy(new Error('Diagnostics limit exceeded')); });
      reply.once('end', () => {
        try {
          if (reply.statusCode !== 200) throw new Error('Runner diagnostics are unavailable');
          resolve(JSON.parse(body) as RunnerDiagnostics);
        } catch (error) { reject(error); }
      });
    });
    query.once('timeout', () => query.destroy(new Error('Runner diagnostics timed out')));
    query.once('error', reject);
    query.end();
  });
}
