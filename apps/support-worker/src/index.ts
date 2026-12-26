import { PublicProposalEditionReceiptSchema } from '@platfolio/contracts';
import { codexIntegration } from './codex-integration.ts';
import { gatewayProfile } from '@platfolio/kernel/gateway-profile-node';
import { configuredInstallationRole } from '@platfolio/contracts/installation-runtime';
import { mkdir } from 'node:fs/promises';
import type { IncomingMessage, RequestListener } from 'node:http';
import { resolve } from 'node:path';
import { AgentConfigurationInputSchema, githubSupportIssues, SupportProposalSchema } from '@platfolio/contracts';
import { createAgentWorker, matchesWorkerCredential, runWorker, type KernelOptions } from '@platfolio/kernel';
import { z } from 'zod';
import { supportConfigFromEnv, supportIssuesFromEnv } from '@platfolio/workspaces/support-config';
import { agentConfiguration, defaultAgentYaml } from './configuration.ts';
import { codexAgentRuntime } from './runtime.ts';
import { gatewayRole } from '../../../packages/kernel/src/gateway-profile.ts';
import { loadPlugins, pluginProfileHeader } from '../../../packages/kernel/src/plugin-loader.ts';
import { supportWorkflow } from './workflow.ts';
import { supportGithubIntegration } from './github-integration.ts';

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

async function configureSupportWorker(env: NodeJS.ProcessEnv): Promise<KernelOptions> {
  const role = configuredInstallationRole(env);
  const support = supportConfigFromEnv(env, role && gatewayProfile(role));
  const github = supportIssuesFromEnv(env, support);
  const credential = env.PLATFOLIO_SUPPORT_WORKER_KEY;
  if (!support || !('publisherKey' in support) || !github || !env.PLATFOLIO_DB_URL || !credential || !/^[\w-]{43}$/.test(credential)) {
    throw new Error('The support worker requires a private project, database, GitHub App, and scoped connection key');
  }
  if (env.PLATFOLIO_SUPPORT_MODEL_CONTEXT !== 'redacted-text') {
    throw new Error('Enable redacted-text model processing explicitly on the publisher spoke');
  }

  const plugins = await loadPlugins(gatewayRole(role), 'support-worker');
  const connectionString = env.PLATFOLIO_DB_URL;
  let ready = false;
  return {
    server: { host: '::', port: Number(env.PORT ?? 8080), socketTimeoutMs: 0 },
    store: { driver: 'postgres', connectionString, ...(env.PLATFOLIO_DB_SCHEMA ? { schema: env.PLATFOLIO_DB_SCHEMA } : {}) },
    requiredServices: ['server', 'store', 'extensions'],
    extensions: [...plugins.extensions, {
      id: 'support-agent',
      requires: ['store'],
      routes: [{
        method: 'GET', path: '/healthz', operationId: 'supportWorkerHealth',
        async handle() { return { status: ready ? 200 : 503, headers: { [pluginProfileHeader]: plugins.digest }, body: { ready } }; },
      }],
      async onBoot({ server, store: persistence, logger }) {
        const store = persistence.supportWorkerStorage;
        if (!store) throw new Error('The support worker requires persistent agent storage');
        const home = resolve(env.PLATFOLIO_SUPPORT_CODEX_HOME ?? '/var/lib/platfolio/codex');
        const cwd = resolve(home, 'workspace');
        await mkdir(cwd, { recursive: true, mode: 0o700 });
        const codexOptions = { executable: env.PLATFOLIO_SUPPORT_CODEX_BINARY ?? 'codex', home, cwd };
        const codex = codexAgentRuntime(codexOptions);
        const marketplace = env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on' && role === 'private';
        const integrations = marketplace
          ? codexIntegration(persistence.runtimeIntegrations, codexOptions, () => logger.warn('Could not dispose Codex integration.'))
          : undefined;
        const source = marketplace
          ? supportGithubIntegration(persistence.runtimeIntegrations, github, () => logger.warn('Could not dispose the GitHub integration.'))
          : undefined;
        const account = integrations ?? codex;
        let agent: Awaited<ReturnType<typeof createAgentWorker>> | undefined;
        const unmount: Array<() => void> = [];
        const shutdown = async () => {
          ready = false;
          for (const remove of unmount.reverse()) remove();
          try { await agent?.dispose(); }
          finally { integrations?.close(); source?.close(); await codex.close(); }
        };
        try {
          if (!await store.ping()) throw new Error('Apply the Platfolio schema before running the support worker');
          const answers = z.record(z.string().regex(/^[a-z0-9-]{1,64}$/), z.string().trim().min(1).max(2000))
            .parse(JSON.parse(env.PLATFOLIO_SUPPORT_APPROVED_ANSWERS || '{}'));
          const workflow = supportWorkflow({
            projectId: support.id, store, issues: source?.issues ?? githubSupportIssues(github), answers,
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
            async publishEdition(id, edition) {
              const response = await fetch(new URL('/api/v1/support/proposals/' + id + '/editions', support.hubApiOrigin), {
                method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(8000),
                headers: { authorization: 'Bearer ' + support.publisherKey, 'content-type': 'application/json' }, body: JSON.stringify(edition),
              });
              const result = response.ok && PublicProposalEditionReceiptSchema.safeParse(await response.json().catch(() => undefined)).data;
              return Boolean(result && result.id === edition.id && result.revision === edition.expectedRevision + 1 &&
                result.changeNote === edition.changeNote);
            },
          });
          const worker = agent = await createAgentWorker({
            projectId: support.id, journal: store, runtime: integrations?.runtime ?? codex.runtime, sources: workflow.sources, tools: workflow.tools,
          });
          const configuration = agentConfiguration(store, support.id, worker,
            env.PLATFOLIO_AGENT_DEFINITIONS ?? defaultAgentYaml(workflow.tools, env.PLATFOLIO_SUPPORT_INSTRUCTIONS));

          let state: 'disconnected' | 'idle' | 'degraded' = 'disconnected';
          let lastRunAt: string | undefined;
          let login: { result: Awaited<ReturnType<typeof account.connect>>; reuseUntil: number } | undefined;
          let loginOpening: ReturnType<typeof account.connect> | undefined;

          const api: RequestListener = async (request, response) => {
            const json = (status: number, value: unknown) => response.writeHead(status, {
              'content-type': 'application/json', 'cache-control': 'no-store',
            }).end(JSON.stringify(value));
            if (!matchesWorkerCredential(request.headers.authorization, credential)) return json(401, { error: 'unauthorized' });
            try {
              if (integrations && request.url === '/runtime-integration/codex') {
                if (request.method === 'GET') return json(200, { ready });
                if (request.method === 'POST') {
                  const parts: Buffer[] = [];
                  let bytes = 0;
                  for await (const part of request) {
                    bytes += part.length;
                    if (bytes > 4096) return json(422, { ready: false });
                    parts.push(part);
                  }
                  const { releaseId } = z.object({ releaseId: z.string().regex(/^integration-[a-f0-9]{64}$/) }).parse(
                    JSON.parse(Buffer.concat(parts).toString('utf8')));
                  const prepared = await integrations.prepare(releaseId);
                  return json(prepared ? 200 : 503, { ready: prepared });
                }
              }
              if (request.method === 'GET' && request.url === '/status') {
                const connected = await account.connected();
                const active = (await store.listAgentRuns(support.id)).some(run => run.status === 'running' && Date.now() - Date.parse(run.startedAt) < 300_000);
                return json(200, { state: !connected ? 'disconnected' : active ? 'working' : state === 'degraded' ? state : 'idle',
                  ...(lastRunAt ? { lastRunAt } : {}) });
              }
              if (request.method === 'POST' && request.url === '/connect') {
                if (await account.connected()) return json(409, { error: 'already-connected' });
                if (login && login.reuseUntil > Date.now()) return json(200, login.result);
                const pending = loginOpening ??= account.connect();
                try {
                  const result = await pending;
                  login = { result, reuseUntil: Date.now() + 60_000 };
                  return json(200, result);
                } finally {
                  if (loginOpening === pending) loginOpening = undefined;
                }
              }
              if (request.method === 'DELETE' && request.url === '/connect') {
                await account.disconnect();
                login = undefined;
                return json(200, { disconnected: true });
              }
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
          };
          for (const path of ['/status', '/connect', '/configuration', ...(integrations ? ['/runtime-integration/codex'] : [])]) unmount.push(server.mountGateway(path, api));
          server.setFallback(async (request) => matchesWorkerCredential(request.headers.authorization, credential)
            ? { status: 404, body: { error: 'not-found' } } : { status: 401, body: { error: 'unauthorized' } });
          worker.start({
            async read() {
              await workflow.reconcile();
              return await account.connected().catch(() => false) ? (await configuration.read()).config : undefined;
            },
            onPoll(outcome) {
              state = outcome;
              if (outcome !== 'degraded') lastRunAt = new Date().toISOString();
            },
          });
          ready = true;
          return shutdown;
        } catch (error) {
          await shutdown();
          throw error;
        }
      },
    }],
  };
}

runWorker('support worker', () => configureSupportWorker(process.env));
