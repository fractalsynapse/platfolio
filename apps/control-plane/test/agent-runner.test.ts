import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { applyMigrations, dropSchema, PostgresStore } from '@platfolio/contracts';
import { createAgentWorker } from '@platfolio/kernel';
import { agentConfiguration, parseAgentYaml } from '../src/support-worker/configuration.ts';
import { agentTool, startAgentMcp } from '../src/support-worker/mcp.ts';
import { z } from 'zod';

const yaml = `agents:
  - id: bug-triage
    persona: Review reproducible bugs.
    objectives: [Review the current inputs.]
    measures: [Save a clear draft.]
    constraints: [Keep reports private.]
    sources: [{name: feedback, filter: issue}]
    tools: [read_report]
`;

test('agent YAML accepts a new definition and rejects executable tags, aliases, and unknown fields', () => {
  assert.equal(parseAgentYaml(yaml)?.concurrency, 3);
  assert.equal(parseAgentYaml(yaml)?.agents[0]?.id, 'bug-triage');
  assert.equal(parseAgentYaml('agents: !<unknown> []'), undefined);
  assert.equal(parseAgentYaml('agents: &agents []\nconcurrency: *agents'), undefined);
  assert.equal(parseAgentYaml(yaml + 'network: true'), undefined);
});

test('MCP sessions reject another turn credential and expose only the assigned tools', async t => {
  const read = (name: string) => agentTool(name, 'Read assigned evidence', z.object({}).strict(), () => name);
  const a = await startAgentMcp([read('read_report')]);
  const b = await startAgentMcp([read('read_issue')]);
  t.after(() => { a.close(); b.close(); });
  const call = (target: typeof a, credential: string, method: string, params?: object) =>
    fetch(target.url, { method: 'POST', headers: { authorization: 'Bearer ' + credential, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  assert.equal((await call(a, b.credential, 'tools/list')).status, 401);
  const list = await (await call(a, a.credential, 'tools/list')).json() as { result: { tools: { name: string }[] } };
  assert.deepEqual(list.result.tools.map(tool => tool.name), ['read_report']);
  const denied = await (await call(a, a.credential, 'tools/call', { name: 'read_issue' })).json() as { result: { isError: boolean } };
  assert.equal(denied.result.isError, true);
});

const db = process.env.PLATFOLIO_DB_URL;
test('Cordis workers share three durable slots, isolate input batches and honor an owner YAML edit', { skip: !db }, async t => {
  const schema = 'agents_' + randomUUID().replaceAll('-', '');
  const store = new PostgresStore({ connectionString: db!, schema, expectedMigrations: [1, 40] });
  t.after(async () => { await store.close(); await dropSchema(db!, schema); });
  await applyMigrations({ connectionString: db!, schema });
  assert.equal(await store.ping(), true);
  const projectId = 'test-project';
  const readers = ['a', 'b', 'c', 'd'];
  const pending = new Set(readers);
  const entered: string[] = [];
  const release = new Map<string, () => void>();
  const read = (input: string) => agentTool('read_report', 'Read assigned report', z.object({}).strict(), () => input);
  const forbidden = agentTool('read_other', 'Read another source', z.object({}).strict(), () => 'other');
  const worker = () => createAgentWorker({
    projectId, journal: store, tools: [read(''), forbidden],
    sources: [{
      name: 'feedback', filters: ['issue'],
      async prepare(filter) {
        assert.equal(filter, 'issue');
        return [...pending].map(input => ({
          inputKeys: [input], tools: [read(input), forbidden],
          async commit(active) {
            assert.ok(await active());
            pending.delete(input);
            return 1;
          },
        }));
      },
    }],
    runtime: { async run(instructions, tools, signal) {
      assert.match(instructions, /Review reproducible bugs/);
      assert.deepEqual(tools.map(tool => tool.name), ['read_report']);
      const input = await tools[0]!.call({}) as string;
      entered.push(input);
      await new Promise<void>(done => {
        release.set(input, done);
        signal.addEventListener('abort', () => done(), { once: true });
      });
    } },
  });
  const a = await worker();
  const b = await worker();
  try {
    const manager = agentConfiguration(store, projectId, a, 'agents: []');
    assert.equal(await manager.save(0, yaml.replace('read_report', 'unknown_tool')), 'invalid');
    assert.equal(await manager.save(0, yaml), 'saved');
    assert.equal(await manager.save(0, yaml), 'conflict');
    const config = (await agentConfiguration(store, projectId, b, 'agents: []').read()).config;
    assert.equal(config.concurrency, 3);
    await Promise.all([a.poll(config), b.poll(config)]);
    await until(() => release.size === 3);
    assert.deepEqual(entered, ['a', 'b', 'c']);
    assert.equal((await store.listAgentRuns(projectId)).filter(run => run.status === 'running').length, 3);
    release.get('a')!();
    await until(async () => (await store.listAgentRuns(projectId)).some(run => run.status === 'saved'));
    await b.poll(config);
    await until(() => release.size === 4);
    assert.deepEqual(entered, readers);
    for (const done of release.values()) done();
    await until(async () => (await store.listAgentRuns(projectId)).filter(run => run.status === 'saved').length === 4);
    const runs = (await manager.view()).runs;
    assert.ok(runs.every(run => run.agent === 'bug-triage' && run.calls === 1 && run.decisions === 1));
    assert.equal((await store.listAgentRuns('another-project')).length, 0);
  } finally {
    for (const done of release.values()) done();
    await Promise.all([a.dispose(), b.dispose()]);
  }
});

async function until(check: () => boolean | Promise<boolean>) {
  for (let pass = 0; pass < 80; pass++) {
    if (await check()) return;
    await delay(25);
  }
  assert.fail('Expected run state was not reached');
}
