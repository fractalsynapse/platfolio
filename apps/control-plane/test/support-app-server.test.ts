import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CodexAppServer } from '../src/support-worker/app-server.ts';

test('App Server retry notifications do not discard the support turn', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'platfolio-support-protocol-'));
  const executable = join(cwd, 'app-server-fixture');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(executable, `#!${process.execPath}
const assert = require('node:assert/strict');
const readline = require('node:readline');
const send = message => console.log(JSON.stringify(message));
const turn = { id: 'fixture-turn', status: 'inProgress' };
readline.createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') send({ id, result: {} });
  if (method === 'thread/start') {
    assert.equal(params.sandbox, 'read-only');
    send({ id, result: { thread: { id: 'fixture-thread' } } });
  }
  if (method === 'turn/start') {
    assert.deepEqual(params.sandboxPolicy, { type: 'readOnly', networkAccess: false });
    assert.deepEqual(params.input, [{ type: 'text', text: 'Review synthetic feedback.', text_elements: [] }]);
    send({ id, result: { turn } });
    send({ method: 'error', params: { threadId: params.threadId, turnId: turn.id, willRetry: true } });
    send({ method: 'turn/completed', params: { threadId: params.threadId, turn: { ...turn, status: 'completed' } } });
  }
});
`, { mode: 0o700 });
  const app = new CodexAppServer({ executable, cwd, home: cwd,
    mcpUrl: 'http://127.0.0.1:12345/mcp', mcpCredential: 'local-fixture-only' });
  try {
    await app.initialize();
    await app.turn('Review through the scoped tools.', 'Review synthetic feedback.');
  } finally {
    app.close();
  }
});
