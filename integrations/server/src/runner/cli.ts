import { setTimeout as wait } from 'node:timers/promises';
import type { CliCommand, CliContribution, CliResult } from '../../../../packages/contracts/src/cli.ts';
import { readRunnerDiagnostics, workspaceJobBlockers, type RunnerDiagnostics } from './diagnostics.ts';
import { execute, runnerVersion } from './preflight.ts';

type Flags = { installation?: string; service?: string; since?: string; lines?: string; teamSlug?: string; follow: boolean; positional: string[] };
const flagsFor = new Map([['--installation', 'installation'], ['--service', 'service'], ['--since', 'since'],
  ['--lines', 'lines'], ['--team-slug', 'teamSlug']] as const);

function parse(args: string[], accepted: readonly string[]): Flags | undefined {
  const flags: Flags = { follow: false, positional: [] };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (!arg.startsWith('-')) { flags.positional.push(arg); continue; }
    if (!accepted.includes(arg)) return;
    if (arg === '--follow') { flags.follow = true; continue; }
    const field = flagsFor.get(arg as Parameters<typeof flagsFor.get>[0]);
    const value = args[++index];
    if (!field || flags[field] !== undefined || !value || value.startsWith('-') || value.length > 300) return;
    flags[field] = value;
  }
  return flags;
}

const invalid: CliResult = { exit: 2, code: 'invalid_arguments', firstBlocker: { message: 'Check the command arguments.', remediation: 'Run the command with --help.' } };
const administrator: CliResult = { exit: 3, code: 'local_admin_required', firstBlocker: { message: 'This command requires a local administrator.' } };
const stale: CliResult = { exit: 4, code: 'observation_stale', firstBlocker: {
  message: 'The runner has no recent verified observation.', remediation: 'Check the enrollment unit and the runner’s outbound connection.' } };
const ok = (code: string, value: unknown): CliResult => ({ code, exit: 0, value });
const issue = (code: string, message: string, remediation?: string, value?: unknown): CliResult => ({
  code, exit: 1, firstBlocker: { message, ...(remediation ? { remediation } : {}) }, ...(value === undefined ? {} : { value }),
});

async function serviceStates() {
  const units = ['platfolio-server-runner-discovery.timer', 'platfolio-server-runner-enrollment.service',
    'platfolio-server-engine.service', 'platfolio-server-updater.timer'];
  return Object.fromEntries(await Promise.all(units.map(async unit => [unit, await execute('/usr/bin/systemctl',
    ['show', '--property=ActiveState', '--value', unit], { timeout: 2500 }).then(result => result.stdout.trim(), () => 'unknown')] as const)));
}

function status(snapshot: RunnerDiagnostics, units: Awaited<ReturnType<typeof serviceStates>>) {
  return { runnerVersion: snapshot.runnerVersion, units, owner: snapshot.owner,
    observed: snapshot.observed ?? null, proxy: snapshot.proxy ?? null, update: snapshot.update ?? null,
    ...(snapshot.observed ? { evidence: Date.now() - Date.parse(snapshot.observed.observedAt) < 90_000 ? 'fresh' : 'cached' } : { evidence: 'unknown' }),
    activeJobs: snapshot.jobs.filter(job => job.state === 'applying').length,
    blockedJobs: snapshot.jobs.filter(job => job.state === 'blocked').length,
  };
}

function health(snapshot: RunnerDiagnostics, units: Awaited<ReturnType<typeof serviceStates>>): CliResult {
  const value = status(snapshot, units);
  if (value.evidence !== 'fresh') return { ...stale, value };
  if (snapshot.observed?.certificate.state === 'renewal_blocked') {
    return issue('certificate_renewal_blocked', 'HTTPS still serves the observed leaf, but certificate renewal failed.',
      'Open Runner certificates and check the saved DNS connection or temporary authorization.', value);
  }
  if (snapshot.observed?.state !== 'ready') {
    const failed = Object.entries(snapshot.observed?.checks ?? {}).find(([, result]) => result !== 'passed');
    return issue('runner_not_ready', 'The runner is awaiting verified readiness.', failed ? 'Check ' + failed[0] + ' on this host.' : 'Check Server runners in the owning installation.', value);
  }
  if (snapshot.owner.fleetId && (snapshot.proxy?.state !== 'verified' || Date.now() - Date.parse(snapshot.proxy.observedAt) >= 90_000)) {
    return issue('proxy_unverified', 'The managed ingress proxy lacks a recent verified observation.', 'Inspect proxy events and check local service health.', value);
  }
  const blocked = snapshot.jobs.find(job => job.kind === 'workspace' && job.state === 'blocked' && job.blocker);
  if (blocked?.kind === 'workspace' && blocked.blocker) {
    return issue(blocked.blocker, workspaceJobBlockers[blocked.blocker],
      'Run platfolio runner jobs show ' + blocked.id + ' --json for the deployment details.', { ...value, blockedJob: blocked });
  }
  return ok('runner_ready', value);
}

function verifiedOrigin(input: string) {
  const url = URL.parse(input);
  return url?.protocol === 'https:' && url.origin === input && !url.username && !url.password ? url.origin : undefined;
}

function connections(snapshot: RunnerDiagnostics) {
  const owner = snapshot.owner;
  const byInstallation = new Map(snapshot.jobs.filter(job => job.installationId !== owner.installationId)
    .map(job => [job.installationId, { installationId: job.installationId, teamId: job.teamId,
      relationship: 'observed_workload' as const, approval: 'check_fleet_access' as const }]));
  return [{ installationId: owner.installationId, teamId: owner.teamId, relationship: 'fleet_owner' as const,
    role: owner.role, api: owner.api, lastContact: snapshot.observed?.observedAt ?? null, state: snapshot.observed?.state ?? 'unknown' },
  ...byInstallation.values()];
}

type Dependencies = {
  read: typeof readRunnerDiagnostics;
  services: typeof serviceStates;
  isAdmin: () => boolean;
  startUpdater: () => Promise<unknown>;
};

export function runnerCli(overrides: Partial<Dependencies> = {}): CliContribution {
  const deps: Dependencies = { read: readRunnerDiagnostics, services: serviceStates, isAdmin: () => process.getuid?.() === 0,
    startUpdater: () => execute('/usr/bin/systemctl', ['start', '--no-block', 'platfolio-server-updater.service'], { timeout: 4000 }), ...overrides };
  function command(id: string, summary: string, usage: string, allowed: string[], size: number,
    run: (flags: Flags, snapshot: RunnerDiagnostics, emit: (result: CliResult) => void) => Promise<CliResult | undefined>): CliCommand {
    return { id: 'runner.' + id, summary, usage, async run(args, emit) {
      const flags = parse(args, allowed);
      if (!flags || flags.positional.length !== size) return invalid;
      let snapshot: RunnerDiagnostics;
      try { snapshot = await deps.read(); }
      catch (error) {
        const signal = (error as NodeJS.ErrnoException).code;
        if (signal === 'EACCES' || signal === 'EPERM') return { exit: 3, code: 'observer_access_required', firstBlocker: {
          message: 'The local account cannot read runner diagnostics.', remediation: 'Use a local account in the platfolio-runner-observer group.' } };
        return { ...stale, code: 'diagnostics_unavailable', value: { runnerVersion, units: await deps.services() } };
      }
      return run(flags, snapshot, emit);
    } };
  }
  const reports = [
    command('status', 'Show runner, certificate, release and proxy health.', '', [], 0, async (_, snapshot) => health(snapshot, await deps.services())),
    command('doctor', 'Report the first blocking readiness check.', '', [], 0, async (_, snapshot) => health(snapshot, await deps.services())),
    command('certificates.list', 'Show the observed ingress certificate and expiration.', '[--installation ID]', ['--installation'], 0, async (flags, snapshot) => {
      if (flags.installation && flags.installation !== snapshot.owner.installationId) return invalid;
      return snapshot.observed ? ok('certificates', { installationId: snapshot.owner.installationId, certificates: [snapshot.observed.certificate],
        evidence: Date.now() - Date.parse(snapshot.observed.observedAt) < 90_000 ? 'fresh' : 'cached' }) : stale;
    }),
    command('jobs.list', 'List locally observed fleet jobs.', '[--installation ID]', ['--installation'], 0,
      async (flags, snapshot) => ok('jobs', snapshot.jobs.filter(job => !flags.installation || flags.installation === job.installationId))),
    command('jobs.show', 'Show a locally recorded operation.', 'JOB [--installation ID]', ['--installation'], 1, async (flags, snapshot) => {
      const jobs = snapshot.jobs.filter(row => !flags.installation || flags.installation === row.installationId);
      const job = jobs.find(row => row.id === flags.positional[0]) ?? jobs.find(row => row.placementId === flags.positional[0]);
      if (!job) return issue('job_not_observed', 'No matching operation appears in the local runner journal.');
        if (job.kind === 'workspace' && job.blocker) {
        return issue(job.blocker, workspaceJobBlockers[job.blocker], 'Check the matching operation in the owning installation.', job);
      }
      return ok('job', job);
    }),
    command('connections.list', 'Show the owner and installation scopes observed on this host.', '', [], 0,
      async (_, snapshot) => ok('connections', connections(snapshot))),
    command('connections.show', 'Show an observed installation relationship.', 'INSTALLATION', [], 1, async (flags, snapshot) => {
      const connection = connections(snapshot).find(row => row.installationId === flags.positional[0]);
      return connection ? ok('connection', connection) : issue('installation_not_observed', 'This runner has no local evidence for that installation.');
    }),
    command('connections.connect', 'Open the owner review for shared fleet access.', 'HTTPS_ORIGIN [--team-slug SLUG]', ['--team-slug'], 1,
      async (flags, snapshot) => connectionReview('connect', flags, snapshot)),
    command('connections.disconnect', 'Open the owner review to revoke delegated access.', 'INSTALLATION [--team-slug SLUG]', ['--team-slug'], 1,
      async (flags, snapshot) => connectionReview('disconnect', flags, snapshot)),
    command('updates.status', 'Show the locally recorded installed and approved release.', '', [], 0,
      async (_, snapshot) => snapshot.update ? ok('update_status', snapshot.update) : stale),
    command('updates.check', 'Read the local updater and its current approved assignment.', '', [], 0, async (_, snapshot) => {
      const units = await deps.services();
      return snapshot.update ? ok('update_check', { ...snapshot.update, timer: units['platfolio-server-updater.timer'], activeJobs: snapshot.jobs.some(job => job.state === 'applying') }) : stale;
    }),
    command('updates.retry', 'Ask the local updater to resume its approved assignment.', '', [], 0, async (_, snapshot) => {
      if (!deps.isAdmin()) return administrator;
      if (!snapshot.update?.assignmentId || ['verified', 'rolled_back'].includes(snapshot.update.state)) {
        return issue('no_retryable_assignment', 'No local update assignment can be resumed.', 'Review fleet updates in the owning installation.');
      }
      try {
        await deps.startUpdater();
        return ok('update_requested', { assignmentId: snapshot.update.assignmentId });
      } catch {
        return issue('updater_unavailable', 'The updater service did not accept the request.');
      }
    }),
    command('logs', 'Read sanitized local diagnostic transitions.', '[--service runner|proxy|updater] [--since 15m] [--lines N] [--follow]',
      ['--service', '--since', '--lines', '--follow'], 0, async (flags, snapshot, emit) => {
        const seconds = /^(\d{1,4})(s|m|h)$/.exec(flags.since ?? '1h');
        const limit = Number(flags.lines ?? '50');
        if (!seconds || !Number.isInteger(limit) || limit < 1 || limit > 200 ||
            flags.service && !['runner', 'proxy', 'updater'].includes(flags.service)) return invalid;
        const window = Number(seconds[1]) * (seconds[2] === 'h' ? 3_600_000 : seconds[2] === 'm' ? 60_000 : 1000);
        if (window <= 0 || window > 86_400_000) return invalid;
        const start = Date.now() - window;
        const select = (value: RunnerDiagnostics) => value.events.filter(event => (!flags.service || event.service === flags.service) &&
          Date.parse(event.observedAt) >= start).slice(-limit);
        if (!flags.follow) return ok('diagnostic_events', select(snapshot));
        const stop = new AbortController();
        const cancel = () => stop.abort();
        process.once('SIGINT', cancel);
        process.once('SIGTERM', cancel);
        const seen = new Set<string>();
        try {
          let current = snapshot;
          while (!stop.signal.aborted) {
            const latest = select(current);
            const active = new Set(latest.map(event => JSON.stringify(event)));
            for (const key of seen) if (!active.has(key)) seen.delete(key);
            for (const event of latest) {
              const key = JSON.stringify(event);
              if (seen.has(key)) continue;
              seen.add(key);
              emit(ok('diagnostic_event', event));
            }
            await wait(2000, undefined, { signal: stop.signal });
            current = await deps.read();
          }
        } catch {
          if (!stop.signal.aborted) return stale;
        } finally {
          process.off('SIGINT', cancel);
          process.off('SIGTERM', cancel);
        }
      }),
  ];
  return { package: '@platfolio/server', commands: reports };
}

function connectionReview(action: 'connect' | 'disconnect', flags: Flags, snapshot: RunnerDiagnostics): CliResult {
  const target = flags.positional[0]!;
  if (action === 'connect' && (!verifiedOrigin(target) || target === snapshot.owner.site || target === snapshot.owner.api) ||
      action === 'disconnect' && (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(target) || target === snapshot.owner.installationId) ||
      flags.teamSlug && !/^[a-z0-9][a-z0-9-]{0,79}$/.test(flags.teamSlug)) return invalid;
  const origin = verifiedOrigin(snapshot.owner.site ?? '') ?? verifiedOrigin(snapshot.owner.api);
  if (!origin) return stale;
  const path = flags.teamSlug ? '/dashboard/teams/' + flags.teamSlug + '/connections/server-runners/access' : '/dashboard/teams';
  return { exit: 1, code: 'interactive_review_required',
    value: { action, target, fleetId: snapshot.owner.fleetId, ownerInstallation: snapshot.owner.installationId },
    firstBlocker: { message: 'A fleet owner must review this change in Fleet access.',
      remediation: action === 'connect' ? 'Offer scoped access there, then accept it from the receiving installation.' : 'Revoke the named delegation there after reviewing affected workloads.',
      reviewUrl: new URL(path, origin).href } };
}
