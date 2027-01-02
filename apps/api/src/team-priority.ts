import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { teamPriorityETag } from '@platfolio/contracts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';
import { compactProposal, filterPublicProposals, type publicProposalReaders } from './public-proposals.ts';

export function bindTeamPriority(contract: ProductContract, context: KernelContext, projectIds: ReadonlySet<string>,
  proposals: ReturnType<typeof publicProposalReaders>['read'],
  sandboxClock?: { teamId: string; projectId: string; read: () => Promise<Date | undefined> }) {
  async function scope(personId: string, path: Groups['path']) {
    const projectId = String(path.projectId);
    if (!projectIds.has(projectId)) return;
    const teamId = String(path.teamId);
    let simulated: Date | undefined;
    if (teamId === sandboxClock?.teamId && projectId === sandboxClock.projectId) {
      const membership = await context.store.getTeamMember(teamId, personId);
      if (!membership.ok || membership.value.role !== 'owner') return;
      simulated = await sandboxClock.read();
    }
    return { personId, projectId, teamId, now: (simulated ?? new Date()).toISOString() };
  }

  async function inspect(personId: string, path: Groups['path']) {
    const address = await scope(personId, path);
    if (!address) return;
    const state = await context.store.readTeamPriority(address);
    if (state) return { ...state, projectId: address.projectId, at: new Date(address.now) };
  }

  return {
    reads: [
      bindOperatorReader(contract, context, 'getTeamCredits', async (personId, { path }) => {
        const state = await inspect(personId, path);
        return state ? { status: 200, body: state.ballot.budget } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'getTeamBallot', async (personId, { path }) => {
        const state = await inspect(personId, path);
        return state ? { status: 200, body: state.ballot, etag: teamPriorityETag(state.ballot.budget, String(path.teamId)) } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'listTeamPriorityProposals', async (personId, { path, query }) => {
        const state = await inspect(personId, path);
        if (!state) return { status: 404 };
        const { cursor, limit = 30, view = 'all', ...filters } = query;
        const rows = (await proposals(state.at, state.projectId)).map(row => ({ ...row, topic: row.topic ?? 'general', topicLabel: row.topicLabel ?? 'General' }));
        const topics = Array.from(new Map(rows.map(row => [row.topic, { id: row.topic, label: row.topicLabel }])).values())
          .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id)).slice(0, 100);
        const shortlist = new Set(state.shortlisted);
        const matches = filterPublicProposals(view === 'shortlisted' ? rows.filter(row => shortlist.has(row.id)) : rows, filters);
        const { periodId, revision } = state.ballot.budget;
        const page = paginateById(matches, Number(limit), cursor as string | undefined, ['team-priority',
          path.teamId, state.projectId, view, periodId, revision, Object.entries(filters).sort()]);
        const direct = new Map(state.ballot.allocations.map(({ proposalId, credits }) => [proposalId, credits]));
        const converted = new Map((state.convertedAllocations ?? []).map(({ proposalId, credits }) => [proposalId, credits]));
        return { status: 200, body: {
          ...page, items: page.items.map(proposal => ({
            proposal: compactProposal(proposal), shortlisted: shortlist.has(proposal.id), directCredits: direct.get(proposal.id) ?? 0, convertedCredits: converted.get(proposal.id) ?? 0,
          })),
          matchingCount: matches.length, projectCount: rows.length, topics,
        } };
      }),
    ],
    write: bindProtectedOperation(contract, context, 'setTeamBallot', async ({ operator, path, headers, body }) => {
      const address = await scope(operator.person.id, path);
      if (!address) return { status: 404 };
      const result = await context.store.writeTeamPriority(address, {
        revision: headers.get('If-Match')!, key: headers.get('Idempotency-Key')!,
        draft: body as components['schemas']['TeamBallotWrite'],
      });
      if ('status' in result) return result;
      return { status: 200, body: result, etag: teamPriorityETag(result.budget, address.teamId) };
    }),
  };
}
