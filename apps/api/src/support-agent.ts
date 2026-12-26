import { createHash } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import type { supportWorkerClient } from '../../control-plane/src/support-worker-client.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

type Model = components['schemas'];
const missing = { status: 404 } as const;
const unavailable = { status: 503, reason: 'The support worker is unavailable. Feedback and local triage are still available.' } as const;

export function bindSupportAgent(contract: ProductContract, context: KernelContext, config: SupportConfig | undefined,
  worker?: ReturnType<typeof supportWorkerClient>) {
  if (!worker || config?.role !== 'private') return { reads: [], writes: [] };
  const { store } = context;

  async function owner(personId: string, path: Groups['path']) {
    const teamId = String(path.teamId);
    if (path.projectId !== config!.id) return false;
    const [team, member] = await Promise.all([store.getTeam(teamId), store.getTeamMember(teamId, personId)]);
    return team.ok && team.value.name === config!.team && member.ok && member.value.role === 'owner';
  }

  async function status(): Promise<Model['AgentStatus']> {
    const [agent, view] = await Promise.all([worker!.status(), worker!.configuration()]);
    const selected = view.settings?.agents.find(entry => entry.id === 'support') ?? view.settings?.agents[0];
    const state = selected?.enabled === false ? 'disabled' : agent.state === 'working' ? 'busy' : agent.state === 'degraded'
      ? 'failed' : agent.state === 'disconnected' ? 'awaiting_auth' : 'ready';
    return { state,
      config: { enabled: selected?.enabled ?? true, persona: selected?.persona ?? 'Support agent', objectives: selected?.objectives ?? [],
        measures: selected?.measures ?? [], constraints: selected?.constraints ?? [], allowedActions: selected?.tools ?? [],
        maxConcurrent: view.concurrency, cadenceMinutes: selected?.intervalMinutes ?? 10, yaml: view.yaml, revision: view.revision },
      tools: view.tools.map(tool => tool.name), sources: view.sources.map(source => source.name),
      active: view.runs.filter(run => run.status === 'running' && Date.now() - Date.parse(run.startedAt) < 300_000).length,
      ...(agent.lastRunAt ? { lastObservedAt: agent.lastRunAt } : {}),
    };
  }

  const read = bindOperatorReader(contract, context, 'getSupportAgent', async (personId, { path }) => {
    if (!await owner(personId, path)) return missing;
    const body = await status();
    return { status: 200, body, etag: '"' + body.config.revision + '"' };
  });
  const save = bindProtectedOperation(contract, context, 'configureSupportAgent', async ({ operator, path, headers, body }) => {
    if (!await owner(operator.person.id, path)) return missing;
    const input = body as Model['AgentConfig'];
    const current = await worker.configuration();
    if (input.revision !== current.revision || headers.get('If-Match') !== '"' + current.revision + '"') {
      return { status: 412, reason: 'Reload the current worker configuration before saving.' };
    }
    const selected = current.settings?.agents.find(entry => entry.id === 'support') ?? current.settings?.agents[0];
    if (!input.yaml && (!selected || input.repositoryConnectionId)) {
      return { status: 422, reason: 'Use the YAML editor to configure the worker’s approved sources.' };
    }
    const updated = selected && { ...selected, enabled: input.enabled, persona: input.persona, objectives: input.objectives,
      measures: input.measures, constraints: input.constraints, tools: input.allowedActions, intervalMinutes: input.cadenceMinutes };
    const yaml = input.yaml ?? JSON.stringify({ concurrency: input.maxConcurrent,
      agents: current.settings?.agents.map(entry => entry.id === selected?.id ? updated : entry) });
    if (current.yaml === yaml) return { status: 200, body: await status() };
    const result = await worker.saveConfiguration({ revision: current.revision, yaml });
    if (result === 400) return { status: 422, reason: 'Use valid YAML with the scoped tools and sources listed for this worker.' };
    if (result === 409) return { status: 409, reason: 'The configuration changed. Reload to review the current settings.' };
    return { status: 200, body: await status() };
  });
  const start = bindProtectedOperation(contract, context, 'authorizeSupportAgent', async ({ operator, path, headers, body }) => {
    if (!await owner(operator.person.id, path)) return missing;
    if ((body as Model['FlowStart']).continuation !== 'support-agent') return { status: 422 };
    if ((await worker.status()).state !== 'disconnected') return { status: 409, reason: 'The support account is already connected.' };
    const login = await worker.connect().catch(() => undefined);
    if (!login) return unavailable;
    const id = createHash('sha256').update(JSON.stringify([path.teamId, path.projectId, headers.get('Idempotency-Key')])).digest('hex');
    return { status: 200, body: { id, href: login.verificationUrl, userCode: login.userCode } };
  });
  const stop = bindProtectedOperation(contract, context, 'disconnectSupportAgent', async ({ operator, path }) => {
    if (!await owner(operator.person.id, path)) return missing;
    await worker.disconnect();
    return { status: 204 };
  });
  return { reads: [read], writes: [save, start, stop] };
}
