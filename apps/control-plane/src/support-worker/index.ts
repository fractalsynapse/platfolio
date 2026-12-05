import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import { resolve } from 'node:path';
import { AgentConfigurationInputSchema, githubSupportIssues, PostgresStore, SupportProposalSchema } from '@platfolio/contracts';
import { createAgentWorker } from '@platfolio/kernel';
import { z } from 'zod';
import { supportConfigFromEnv, supportIssuesFromEnv } from '../support-config.ts';
import { agentConfiguration, defaultAgentYaml } from './configuration.ts';
import { codexAgentRuntime } from './runtime.ts';
import { supportWorkflow } from './workflow.ts';

function matchesCredential(header: string | undefined, secret: string) {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(header ?? ''), hash('Bearer ' + secret));
}

async function configurationInput(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 150_000) return;
    chunks.push(chunk);
  }
  try {
    const parsed = AgentConfigurationInputSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return;
  }
}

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
    ...(env.PLATFOLIO_DB_SCHEMA ? { schema: env.PLATFOLIO_DB_SCHEMA } : {}), expectedMigrations: [1, 37, 38, 39, 40] });
  if (!await store.ping()) throw new Error('Apply spoke support migrations before running the worker');
  const answers = z.record(z.string().regex(/^[a-z0-9-]{1,64}$/), z.string().trim().min(1).max(2000))
    .parse(JSON.parse(env.PLATFOLIO_SUPPORT_APPROVED_ANSWERS || '{}'));
  const codex = codexAgentRuntime({ executable: env.PLATFOLIO_SUPPORT_CODEX_BINARY ?? 'codex', home, cwd });
  const workflow = supportWorkflow({
    projectId: support.id, store, issues: githubSupportIssues(github), answers,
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
  const worker = await createAgentWorker({
    projectId: support.id, journal: store, runtime: codex.runtime, sources: workflow.sources, tools: workflow.tools,
  });
  const configuration = agentConfiguration(store, support.id, worker,
    env.PLATFOLIO_AGENT_DEFINITIONS ?? defaultAgentYaml(workflow.tools, env.PLATFOLIO_SUPPORT_INSTRUCTIONS));

  let state: 'disconnected' | 'idle' | 'degraded' = 'disconnected';
  let lastRunAt: string | undefined;
  const api = createServer(async (request, response) => {
    const json = (status: number, value: unknown) => response.writeHead(status, {
      'content-type': 'application/json', 'cache-control': 'no-store',
    }).end(JSON.stringify(value));
    if (request.method === 'GET' && request.url === '/healthz') return json(200, { ready: true });
    if (!matchesCredential(request.headers.authorization, credential)) return json(401, { error: 'unauthorized' });
    try {
      if (request.method === 'GET' && request.url === '/status') {
        const connected = await codex.connected();
        const active = (await store.listAgentRuns(support.id)).some(run => run.status === 'running' && Date.now() - Date.parse(run.startedAt) < 300_000);
        return json(200, { state: !connected ? 'disconnected' : active ? 'working' : state === 'degraded' ? state : 'idle',
          ...(lastRunAt ? { lastRunAt } : {}) });
      }
      if (request.method === 'POST' && request.url === '/connect') return json(200, await codex.connect());
      if (request.method === 'GET' && request.url === '/configuration') return json(200, await configuration.view());
      if (request.method === 'PUT' && request.url === '/configuration') {
        const input = await configurationInput(request);
        if (!input) return json(400, { error: 'invalid-configuration' });
        const result = await configuration.save(input.revision, input.yaml);
        switch (result) {
          case 'invalid': return json(400, { error: 'invalid-configuration' });
          case 'conflict': return json(409, { error: 'configuration-changed' });
          case 'saved': return json(200, await configuration.view());
        }
      }
      return json(404, { error: 'not-found' });
    } catch {
      return json(503, { error: 'worker-unavailable' });
    }
  });
  await new Promise<void>((done, refused) => api.once('error', refused).listen(Number(env.PORT ?? 8080), '::', done));
  worker.start({
    async read() {
      await workflow.reconcile();
      return await codex.connected().catch(() => false) ? (await configuration.read()).config : undefined;
    },
    onPoll(outcome) {
      state = outcome;
      if (outcome !== 'degraded') lastRunAt = new Date().toISOString();
    },
  });
  const shutdown = async () => {
    api.closeAllConnections();
    api.close();
    await worker.dispose();
    await codex.close();
    await store.close();
  };
  let closing: Promise<void> | undefined;
  const stop = () => { closing ??= shutdown().catch(() => { process.exitCode = 1; }); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

void main(process.env).catch(() => {
  console.error('Agent worker could not start. Check the spoke database, model context consent, and worker configuration.');
  process.exit(1);
});
