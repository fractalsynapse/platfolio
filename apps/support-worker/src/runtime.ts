import type { AgentRuntime } from '@platfolio/contracts';
import { CodexAppServer, type CodexRunProgress } from './app-server.ts';

export function codexAgentRuntime(options: { executable: string; home: string; cwd: string; progress?: (event: CodexRunProgress) => void }) {
  async function launch() {
    const app = new CodexAppServer(options);
    const close = () => app.close();
    try {
      await app.initialize();
      return { app, close };
    } catch (error) {
      await close();
      throw error;
    }
  }

  // The account service stays open for device authorization. Each turn has a separate
  // child and one turn-local tool catalog, all reading the spoke's connected account.
  let account: ReturnType<typeof launch> | undefined;
  const active = new Set<() => void>();
  let disconnecting = false;
  async function accountService() {
    const current = await (account ??= launch());
    if (!current.app.closed) return current.app;
    account = current.close().then(launch);
    return (await account).app;
  }

  async function readAccount() {
    try { return await accountService(); }
    catch (error) { account = undefined; throw error; }
  }

  const runtime: AgentRuntime = {
    async run(instructions, tools, signal) {
      if (signal.aborted) throw signal.reason;
      if (disconnecting) throw new Error('Support account is disconnecting');
      const session = await launch();
      const stop = () => session.close();
      active.add(stop);
      signal.addEventListener('abort', stop, { once: true });
      try {
        if (signal.aborted) throw signal.reason;
        if (disconnecting) throw new Error('Support account is disconnecting');
        await session.app.turn(instructions, 'Work on the inputs assigned to this run. Record decisions through the available tools.', tools, options.progress);
      } finally {
        active.delete(stop);
        signal.removeEventListener('abort', stop);
        await stop();
      }
    },
  };
  return {
    runtime,
    async connected() { return (await readAccount()).connected(); },
    async connect() { return (await readAccount()).connect(); },
    async disconnect() {
      disconnecting = true;
      try {
        for (const stop of active) stop();
        const current = await readAccount();
        await current.disconnect();
        if (await current.connected()) throw new Error('The support account is still connected');
      } finally { disconnecting = false; }
    },
    async close() { await account?.then(session => session.close(), () => undefined); },
  };
}
