import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { githubSupportIssues, PostgresStore, SupportProposalSchema } from '@platfolio/contracts';
import { z } from 'zod';
import { supportConfigFromEnv, supportIssuesFromEnv } from '../support-config.ts';
import { CodexAppServer } from './app-server.ts';
import { matchesCredential, startAgentMcp } from './mcp.ts';
import { supportTools, supportWorkflow } from './workflow.ts';

async function main(env: NodeJS.ProcessEnv) {
  const support = supportConfigFromEnv(env, env.PLATFOLIO_INSTALLATION_ROLE === 'private' ? 'private' : undefined);
  const github = supportIssuesFromEnv(env, support);
  const credential = env.PLATFOLIO_SUPPORT_WORKER_KEY;
  if (support?.role !== 'private' || !github || !env.PLATFOLIO_DB_URL || !credential || !/^[\w-]{43}$/.test(credential)) {
    throw new Error('The support worker requires a private project, database, GitHub App, and scoped connection key');
  }
  if (env.PLATFOLIO_SUPPORT_MODEL_CONTEXT !== 'redacted-text') {
    throw new Error('Enable redacted-text model processing explicitly on the publisher spoke');
  }
  const home = resolve(env.PLATFOLIO_SUPPORT_CODEX_HOME ?? '/var/lib/platfolio/codex');
  const cwd = resolve(home, 'workspace');
  await mkdir(cwd, { recursive: true, mode: 0o700 });
  const store = new PostgresStore({ connectionString: env.PLATFOLIO_DB_URL,
    ...(env.PLATFOLIO_DB_SCHEMA ? { schema: env.PLATFOLIO_DB_SCHEMA } : {}), expectedMigrations: [1, 37, 38, 39] });
  if (!await store.ping()) throw new Error('Apply spoke support migrations before running the worker');
  const mcp = await startAgentMcp();
  const answers = z.record(z.string().regex(/^[a-z0-9-]{1,64}$/), z.string().trim().min(1).max(2000))
    .parse(JSON.parse(env.PLATFOLIO_SUPPORT_APPROVED_ANSWERS || '{}'));
  const catalog = supportTools([], [], [], answers).tools;
  mcp.expose(catalog);
  let app: CodexAppServer | undefined;
  let initializing: Promise<CodexAppServer> | undefined;
  function runtime() {
    if (app && !app.closed) return Promise.resolve(app);
    initializing ??= (async () => {
      const client = new CodexAppServer({ executable: env.PLATFOLIO_SUPPORT_CODEX_BINARY ?? 'codex',
        home, cwd, mcpUrl: mcp.url, mcpCredential: mcp.credential });
      try { await client.initialize(); }
      catch (error) { client.close(); throw error; }
      app = client;
      return client;
    })().finally(() => { initializing = undefined; });
    return initializing;
  }
  const workflow = supportWorkflow({
    projectId: support.id, store, issues: githubSupportIssues(github), answers,
    agent: {
      async run(instructions, tools) {
        mcp.expose(tools);
        try {
          await (await runtime()).turn(instructions, [
            env.PLATFOLIO_SUPPORT_INSTRUCTIONS?.slice(0, 8000) ?? '',
            'Review the current feedback and changed GitHub issues. Save decisions using Platfolio tools. Suggest template changes only when repository evidence identifies a recurring gap.',
          ].filter(Boolean).join('\n'));
        } finally {
          mcp.expose(catalog);
        }
      },
    },
    async publish(record) {
      const response = await fetch(new URL('/api/v1/support/proposals/' + record.id, support.hubApiOrigin), {
        method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { authorization: 'Bearer ' + support.publisherKey, 'content-type': 'application/json' },
        body: JSON.stringify({ title: record.approved.title, summary: record.approved.summary }),
      });
      if (!response.ok) return;
      const proposal = SupportProposalSchema.parse(await response.json());
      if (proposal.id === record.id && proposal.title === record.approved.title && proposal.summary === record.approved.summary) return proposal;
    },
  });
  const stop = new AbortController();
  let state: 'disconnected' | 'idle' | 'working' | 'degraded' = 'disconnected';
  let lastRunAt: string | undefined;
  const api = createServer(async (request, response) => {
    const json = (status: number, value: unknown) => response.writeHead(status, {
      'content-type': 'application/json', 'cache-control': 'no-store',
    }).end(JSON.stringify(value));
    if (request.method === 'GET' && request.url === '/healthz') return json(200, { ready: true });
    if (!matchesCredential(request.headers.authorization, credential)) return json(401, { error: 'unauthorized' });
    try {
      if (request.method === 'GET' && request.url === '/status') {
        const connected = await (await runtime()).connected();
        return json(200, { state: !connected ? 'disconnected' : state === 'disconnected' ? 'idle' : state,
          ...(lastRunAt ? { lastRunAt } : {}) });
      }
      if (request.method === 'POST' && request.url === '/connect') return json(200, await (await runtime()).connect());
      return json(404, { error: 'not-found' });
    } catch {
      return json(503, { error: 'worker-unavailable' });
    }
  });
  await new Promise<void>((done, refused) => api.once('error', refused).listen(Number(env.PORT ?? 8080), '::', done));
  const shutdown = () => { stop.abort(); app?.close(); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try {
    while (!stop.signal.aborted) {
      try {
        const ready = await runtime().then(client => client.connected()).catch(() => false);
        state = 'working';
        await workflow(ready);
        lastRunAt = new Date().toISOString();
        state = ready ? 'idle' : 'disconnected';
      } catch {
        state = 'degraded';
      }
      await sleep(10 * 60_000, undefined, { signal: stop.signal }).catch(() => undefined);
    }
  } finally {
    api.closeAllConnections();
    api.close();
    mcp.close();
    app?.close();
    await store.close();
  }
}

void main(process.env).catch(() => {
  console.error('Support worker could not start. Check the spoke database, model context consent, and worker configuration.');
  process.exit(1);
});
