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
  const result = await app.request('mcpServerStatus/list', {}) as { data?: Array<{
    name: string; tools: Record<string, { annotations?: { destructiveHint?: boolean; openWorldHint?: boolean } }>;
  }> };
  const spoke = result.data?.find(server => server.name === 'platfolio');
  assert.ok(spoke?.tools.draft_support_case && spoke.tools.read_support_feedback, 'App Server must see the spoke catalog');
  for (const { annotations } of Object.values(spoke.tools)) {
    assert.equal(annotations?.destructiveHint, false);
    assert.equal(annotations?.openWorldHint, false);
  }
  const opened = await app.request('thread/start', {
    ephemeral: true, developerInstructions: 'Exercise thread creation.', approvalPolicy: 'never', sandbox: 'read-only',
  }) as { thread?: { id?: string } };
  assert.ok(opened.thread?.id, 'App Server must open a read-only thread');
  console.log('Codex App Server handshake, spoke MCP discovery, and ephemeral thread creation passed');
} finally {
  app.close();
  mcp.close();
  await rm(cwd, { recursive: true, force: true });
}
