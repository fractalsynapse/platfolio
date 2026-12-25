import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { ContributorRecognitionProfile } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

export function bindContributorRecognition(contract: ProductContract, context: KernelContext, config?: SupportConfig,
  now = () => new Date()) {
  const thresholds = config?.role === 'hub' ? config.contributorThresholds : undefined;
  const { store } = context;
  const isEnabled = (path: Groups['path']) => thresholds && path.projectId === config?.id;
  const preference = (profile?: ContributorRecognitionProfile) => profile ? { listed: true, profile } : { listed: false };
  async function owner(path: Groups['path'], personId: string) {
    if (!isEnabled(path)) return;
    const teamId = String(path.teamId);
    const directory = await store.readTeamDirectory(personId);
    return directory.find(entry => entry.team.id === teamId && entry.role === 'owner');
  }

  const read = bindOperatorReader(contract, context, 'getContributorPreference', async (personId, { path }) => {
    const scope = await owner(path, personId);
    return scope ? { status: 200, body: preference(await store.getContributorRecognition(scope.team.id, config!.id)) } : { status: 404 };
  });
  const write = bindProtectedOperation(contract, context, 'setContributor', async ({ operator, path, body, headers }) => {
    const scope = await owner(path, operator.person.id);
    if (!scope) return { status: 404 };
    const input = body as components['schemas']['ContributorWrite'];
    const details = input.profile ?? { displayName: scope.profile.displayName, handle: scope.team.name, public: true };
    const displayName = details.displayName.trim();
    if (input.listed && (details.handle !== scope.team.name || !details.public || !displayName)) {
      return { status: 422, reason: 'Publish a named profile for this team.' };
    }
    for (const address of [details.website, details.avatarUrl]) {
      if (!address) continue;
      const url = URL.parse(address);
      if (!url || url.protocol !== 'https:' || url.username || url.password) return { status: 422, reason: 'Use public HTTPS profile links.' };
    }
    const profile: ContributorRecognitionProfile | undefined = input.listed ? { ...details, displayName, public: true } : undefined;
    const result = await store.saveContributorRecognition({ teamId: scope.team.id, projectId: config!.id, personId: operator.person.id },
      { ...(profile ? { profile } : {}), key: headers.get('Idempotency-Key')! });
    if (result.status !== 200) return { status: result.status };
    return { status: 200, body: preference(await store.getContributorRecognition(scope.team.id, config!.id)) };
  });

  const publicOperations = {
    async listContributors({ path, query }: Groups) {
      if (!thresholds || !isEnabled(path)) return;
      const at = now();
      const startsAt = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - 11, 1)).toISOString();
      const entries = await store.listContributorRecognition(config!.id, startsAt, at.toISOString());
      const [first, second, third] = thresholds;
      const ordered = entries.filter(({ paidUnits }) => paidUnits > 0)
        .sort((a, b) => b.paidUnits - a.paidUnits || a.id.localeCompare(b.id)).map(({ id, profile, paidUnits }) => ({
          id, team: profile.handle, profile, tier: paidUnits >= third ? 1 : paidUnits >= second ? 2 : paidUnits >= first ? 3 : 4,
        }));
      const page = paginateById(ordered, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined,
        ['contributors', config!.id, startsAt]);
      return { ...page, items: page.items.map(({ id: _, ...entry }) => entry) };
    },
  };
  return { read, write, publicOperations };
}
