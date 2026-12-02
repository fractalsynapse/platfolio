import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodexAppServer } from './app-server.ts';
import { startAgentMcp } from './mcp.ts';
import { supportTools } from './workflow.ts';

const cwd = await mkdtemp(join(tmpdir(), 'platfolio-support-smoke-'));
const home = join(cwd, 'codex');
await mkdir(home, { mode: 0o700 });
const mcp = await startAgentMcp();
mcp.expose(supportTools([], [], []).tools);
const app = new CodexAppServer({ executable: 'codex', home, cwd,
  mcpUrl: mcp.url, mcpCredential: mcp.credential });
try {
  await app.initialize();
  assert.equal(await app.connected(), false);
  const result = await app.request('mcpServerStatus/list', {});
  assert.ok(JSON.stringify(result).includes('draft_support_case'), 'App Server must see the spoke catalog');
  console.log('Codex App Server handshake and spoke MCP tool discovery passed');
} finally {
  app.close();
  mcp.close();
  await rm(cwd, { recursive: true, force: true });
}
