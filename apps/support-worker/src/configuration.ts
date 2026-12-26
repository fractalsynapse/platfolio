import { stringify, parseDocument } from 'yaml';
import { AgentConfigurationSchema, type AgentConfiguration, type AgentJournal } from '@platfolio/contracts';

export function parseAgentYaml(yaml: string) {
  if (yaml.length > 24_000) return;
  try {
    const document = parseDocument(yaml, { schema: 'core' });
    if (document.errors.length || document.warnings.length) return;
    const result = AgentConfigurationSchema.safeParse(document.toJS({ maxAliasCount: 0 }));
    return result.success ? result.data : undefined;
  } catch {
    return;
  }
}

type Catalog = Pick<Awaited<ReturnType<typeof import('@platfolio/kernel').createAgentWorker>>, 'catalog' | 'validate'>;

export function agentConfiguration(store: AgentJournal, projectId: string, registry: Catalog, initialYaml: string) {
  const initial = parseAgentYaml(initialYaml);
  if (!initial || !registry.validate(initial)) {
    throw new Error('The initial agent YAML contains invalid definitions or unavailable capabilities');
  }

  async function read() {
    const current = await store.getAgentConfiguration(projectId) ?? { revision: 0, yaml: initialYaml };
    const config = parseAgentYaml(current.yaml);
    if (!config || !registry.validate(config)) throw new Error('The saved agents require capabilities unavailable in this worker');
    return { current, config };
  }

  async function view() {
    const { current, config } = await read();
    return { ...current, ...registry.catalog, settings: config, concurrency: config.concurrency, runs: await store.listAgentRuns(projectId) };
  }

  return {
    read, view,
    async save(revision: number, yaml: string) {
      const parsed = parseAgentYaml(yaml);
      if (!parsed || !registry.validate(parsed)) return 'invalid';
      return await store.saveAgentConfiguration(projectId, revision, yaml) ? 'saved' : 'conflict';
    },
  };
}

export function defaultAgentYaml(tools: readonly { name: string }[], guidance?: string) {
  const objectives = [
    'Group reports backed by evidence of the same problem. Check existing support work and GitHub issues before drafting.',
    'Ask one focused clarification when needed. Acknowledge general comments without creating engineering work.',
    'Recommend priority for changed GitHub issues and improve repository templates when recurring gaps justify a draft.',
  ];
  const config: AgentConfiguration = {
    concurrency: 3, agents: [{
      id: 'support', enabled: true, intervalMinutes: 10,
      persona: 'You are the support agent for this Platfolio spoke.',
      objectives,
      goals: ['Keep the support backlog reviewable and move actionable reports toward a single canonical case.'],
      measures: ['Reviewable drafts have evidence, expected behavior, and clear scope.', 'Related reports converge on the same work.'],
      constraints: [
        'Draft GitHub and hub proposal text separately. Exclude customer identifiers, credentials, and private details.',
        'Avoid guessing. Leave ambiguous matches for maintainers to decide.',
        ...(guidance?.match(/[\s\S]{1,1000}/g)?.map(part => part.trim()).filter(Boolean).slice(0, 6) ?? []),
      ],
      sources: [{ name: 'feedback' }, { name: 'repository' }],
      tools: tools.map(tool => tool.name),
    }],
  };
  return stringify(config);
}
