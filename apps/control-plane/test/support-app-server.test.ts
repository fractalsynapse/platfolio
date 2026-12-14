import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { agentTool } from '../../support-worker/src/tools.ts';
import { CodexAppServer } from '../../support-worker/src/app-server.ts';

test('App Server retry notifications do not discard the support turn', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'platfolio-support-protocol-'));
  const executable = join(cwd, 'app-server-fixture');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(executable, `#!${process.execPath}
const assert = require('node:assert/strict');
const fs = require('node:fs');
const readline = require('node:readline');
process.on('SIGTERM', () => {
  setTimeout(() => {
    fs.writeFileSync('shutdown-complete', 'closed');
    process.exit(0);
  }, 30);
});
const send = message => console.log(JSON.stringify(message));
const turn = { id: 'fixture-turn', status: 'inProgress' };
let results = 0;
function done() {
  if (++results === 4) send({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: { ...turn, status: 'completed' } } });
}
readline.createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') send({ id, result: {} });
  if (method === 'thread/start') {
    assert.equal(params.sandbox, 'read-only');
    assert.deepEqual(params.dynamicTools.map(tool => [tool.type, tool.name]), [['function', 'read_assigned']]);
    send({ id, result: { thread: { id: 'fixture-thread' } } });
  }
  if (method === 'turn/start') {
    assert.deepEqual(params.sandboxPolicy, { type: 'readOnly', networkAccess: false });
    assert.deepEqual(params.input, [{ type: 'text', text: 'Review synthetic feedback.', text_elements: [] }]);
    send({ id, result: { turn } });
    send({ method: 'error', params: { threadId: params.threadId, turnId: turn.id, willRetry: true } });
    const sample = { threadId: params.threadId, turnId: turn.id, callId: 'call-1', tool: 'read_assigned', arguments: {} };
    send({ id: 'valid', method: 'item/tool/call', params: sample });
    send({ id: 'different-thread', method: 'item/tool/call', params: { ...sample, threadId: 'elsewhere', callId: 'call-2' } });
    send({ id: 'different-tool', method: 'item/tool/call', params: { ...sample, tool: 'write_unassigned', callId: 'call-3' } });
    send({ id: 'replayed', method: 'item/tool/call', params: sample });
  }
  if (id === 'valid') {
    const { result } = JSON.parse(line);
    assert.deepEqual(result, { success: true, contentItems: [{ type: 'inputText', text: '"assigned evidence"' }] });
    done();
  }
  if (['different-thread', 'different-tool', 'replayed'].includes(id)) {
    const { result } = JSON.parse(line);
    assert.equal(result.success, false);
    done();
  }
});
`, { mode: 0o700 });
  const app = new CodexAppServer({ executable, cwd, home: cwd });
  let calls = 0;
  const tool = agentTool('read_assigned', 'Read the assigned report', z.object({}).strict(), () => {
    calls++;
    return 'assigned evidence';
  });
  try {
    await app.initialize();
    await app.turn('Review through the scoped tools.', 'Review synthetic feedback.', [tool]);
    assert.equal(calls, 1);
  } finally {
    await app.close();
  }
  assert.equal(await readFile(join(cwd, 'shutdown-complete'), 'utf8'), 'closed');
});
