import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runnerCli } from '../../../integrations/server/src/runner/cli.ts';
import { listWorkspaceJobs, recordWorkspaceJob, workspaceJobFailure, type RunnerDiagnostics, type WorkspaceJob } from '../../../integrations/server/src/runner/diagnostics.ts';
import { runCli } from '../src/index.ts';

test('the Server command prints versioned diagnostics and requires interactive fleet reviews', async () => {
  const now = new Date().toISOString();
  const snapshot: RunnerDiagnostics = {
    owner: { installationId: 'owner', teamId: 'team', role: 'hub', api: 'https://api.example.test', site: 'https://hub.example.test' },
    runnerVersion: '1.0.0', jobs: [{ id: 'operation', installationId: 'consumer', teamId: 'app-team', placementId: 'placement', state: 'retained' }],
    events: [{ observedAt: now, code: 'certificate_renewal_blocked', service: 'runner' }],
  };
  const contribution = runnerCli({ read: async () => snapshot, services: async () => ({}), isAdmin: () => false });
  const approved = new Map([[contribution.package, contribution.commands.map(command => command.id)]]);
  async function invoke(args: string[]) {
    const lines: string[] = [];
    const exit = await runCli(['runner', ...args, '--json'], { version: '1.0.0', approved, contributions: [contribution], emit: line => lines.push(line) });
    assert.equal(lines.length, 1);
    const log = JSON.parse(lines[0]!);
    assert.equal(log.schemaVersion, 1);
    assert.ok(log.observedAt);
    return { exit, log };
  }
  assert.equal((await invoke(['status'])).exit, 4);
  assert.equal((await invoke(['logs', '--service', 'runner', '--lines', '1'])).log.result[0].code, 'certificate_renewal_blocked');
  const { exit, log } = await invoke(['connections', 'connect', 'https://consumer.example.test', '--team-slug', 'host-team']);
  assert.equal(exit, 1);
  assert.equal(log.code, 'interactive_review_required');
  assert.equal(log.firstBlocker.reviewUrl, 'https://hub.example.test/dashboard/teams/host-team/connections/server-runners/access');
  assert.equal((await invoke(['connections', 'disconnect', 'owner'])).exit, 2);
  assert.equal((await invoke(['updates', 'retry'])).exit, 3);
  assert.equal((await invoke(['jobs', 'show', 'operation', '--installation', 'consumer'])).exit, 0);
  assert.equal((await invoke(['jobs', 'show', 'operation', '--installation', 'another'])).exit, 1);
  assert.equal((await invoke(['shell'])).exit, 2);
});

test('unapproved command contributions do not execute their handler', async () => {
  const contribution = runnerCli({ read: async () => { throw new Error('Should not run'); } });
  const lines: string[] = [];
  assert.equal(await runCli(['runner', 'status', '--json'], { version: '1.0.0',
    approved: new Map([[contribution.package, ['runner.shell']]]), contributions: [contribution], emit: line => lines.push(line) }), 1);
  assert.equal(JSON.parse(lines[0]!).code, 'cli_unavailable');
});

test('the Server CLI reports the retained workspace phase and a sanitized Compose failure', async context => {
  const root = await mkdtemp(join(tmpdir(), 'runner-workspace-cli-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const placementId = '410c7131-2901-4a0d-872a-ab4f83394990';
  const directory = join(root, placementId);
  await mkdir(directory);
  const error = Object.assign(new Error('provider diagnostic must stay private'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  const job: WorkspaceJob = { id: 'workspace-operation', installationId: 'hub', teamId: 'team', placementId, kind: 'workspace',
    state: 'blocked', phase: 'compose', blocker: workspaceJobFailure('compose', error), observedAt: new Date().toISOString() };
  const saved = { ...job, stderr: error.message };
  await recordWorkspaceJob(directory, saved);
  const snapshot: RunnerDiagnostics = {
    owner: { installationId: 'hub', teamId: 'team', role: 'hub', api: 'https://api.example.test' },
    runnerVersion: '1.0.0', jobs: await listWorkspaceJobs(root), events: [],
  };
  assert.deepEqual(snapshot.jobs, [job]);
  const contribution = runnerCli({ read: async () => snapshot });
  const approved = new Map([[contribution.package, contribution.commands.map(command => command.id)]]);
  for (const id of [job.id, placementId]) {
    const lines: string[] = [];
    assert.equal(await runCli(['runner', 'jobs', 'show', id, '--json'], {
      version: '1.0.0', approved, contributions: [contribution], emit: line => lines.push(line),
    }), 1);
    const result = JSON.parse(lines[0]!);
    assert.equal(result.code, 'compose_output_limit');
    assert.equal(result.result.phase, 'compose');
    assert.equal(result.result.id, job.id);
    assert.doesNotMatch(lines[0]!, /provider diagnostic must stay private/);
  }
});
