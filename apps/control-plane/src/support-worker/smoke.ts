import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodexAppServer } from './app-server.ts';
import { supportTools } from './workflow.ts';

const cwd = await mkdtemp(join(tmpdir(), 'platfolio-support-smoke-'));
const home = join(cwd, 'codex');
await mkdir(home, { mode: 0o700 });
const app = new CodexAppServer({ executable: 'codex', home, cwd });
try {
  await app.initialize();
  assert.equal(await app.connected(), false);
  const opened = await app.startThread('Exercise thread creation.', supportTools([], [], []).tools);
  assert.ok(opened.id, 'App Server must open a read-only thread with the supplied tools');
  console.log('Codex App Server handshake and ephemeral tool thread creation passed');
} finally {
  await app.close();
  await rm(cwd, { recursive: true, force: true });
}
