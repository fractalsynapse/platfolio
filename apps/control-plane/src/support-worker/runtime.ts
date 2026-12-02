import type { AgentRuntime, AgentTool } from '@platfolio/contracts';
import { CodexAppServer } from './app-server.ts';
import { startAgentMcp } from './mcp.ts';

export function codexAgentRuntime(options: { executable: string; home: string; cwd: string }) {
  async function launch(tools: readonly AgentTool[]) {
    const mcp = await startAgentMcp(tools);
    const app = new CodexAppServer({ ...options, mcpUrl: mcp.url, mcpCredential: mcp.credential });
    const close = () => { app.close(); mcp.close(); };
    try {
      await app.initialize();
      return { app, close };
    } catch (error) {
      close();
      throw error;
    }
  }

  // The account service stays open for device authorization. Each turn has a separate
  // child and one immutable MCP catalog, all reading the spoke's connected account.
  let account: ReturnType<typeof launch> | undefined;
  async function accountService() {
    const current = await (account ??= launch([]));
    if (!current.app.closed) return current.app;
    current.close();
    account = launch([]);
    return (await account).app;
  }

  async function readAccount() {
    try { return await accountService(); }
    catch (error) { account = undefined; throw error; }
  }

  const runtime: AgentRuntime = {
    async run(instructions, tools, signal) {
      if (signal.aborted) throw signal.reason;
      const session = await launch(tools);
      const stop = () => session.close();
      signal.addEventListener('abort', stop, { once: true });
      try {
        if (signal.aborted) throw signal.reason;
        await session.app.turn(instructions, 'Work on the inputs assigned to this run. Record decisions through the available tools.');
      } finally {
        signal.removeEventListener('abort', stop);
        stop();
      }
    },
  };
  return {
    runtime,
    async connected() { return (await readAccount()).connected(); },
    async connect() { return (await readAccount()).connect(); },
    async close() { await account?.then(session => session.close(), () => undefined); },
  };
}
