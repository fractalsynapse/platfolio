import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { developmentCycle, proposalOpen, type RankedProposal } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { Groups } from './public-operations.ts';

type Proposal = components['schemas']['Proposal'];
type StoredEdition = Awaited<ReturnType<KernelContext['store']['listPublicProposalEditions']>>[number];

function editionMetadata({ id, revision, publishedAt, changeNote }: StoredEdition) {
  return { id, revision, publishedAt, changeNote };
}

function withEdition(proposal: Proposal, current: StoredEdition, edition = current): Proposal {
  return { ...proposal, title: edition.title, summary: edition.summary, document: edition.document,
    edition: editionMetadata(edition), currentEditionId: current.id, ...(edition.topic ? { topic: edition.topic } : {}),
    updatedAt: Date.parse(current.publishedAt) > Date.parse(proposal.updatedAt ?? '') ? current.publishedAt : (proposal.updatedAt ?? current.publishedAt) };
}

export function compactProposal({ document: _document, ...summary }: Proposal) {
  return summary;
}

const activeStates = new Set<Proposal['state']>(['accepted', 'implementing', 'staging']);

function publicProposal(projectId: string, proposal: RankedProposal, cycleStart: string, observedAt: string): Proposal {
  const { milestone, reviewStatus } = proposal;
  const release = milestone?.state === 'delivered' && milestone.release?.kind === 'published' ? milestone.release : undefined;
  let state: Proposal['state'] = 'voting';
  if (release) state = 'delivered';
  else if (milestone) state = milestone.phase ?? 'implementing';
  else if (reviewStatus?.decision === 'accepted') state = 'accepted';
  else if (reviewStatus?.decision === 'deferred') state = 'deferred';
  else if (reviewStatus?.decision === 'declined') state = 'closed';
  else if (reviewStatus) state = 'in_review';

  const votingOpen = !release && !milestone && proposalOpen(reviewStatus);
  return {
    id: proposal.id, projectId, title: proposal.title, summary: proposal.summary, state,
    publishedAt: proposal.publishedAt, updatedAt: milestone?.phaseAt ?? milestone?.at ?? proposal.publishedAt,
    totalCredits: proposal.credits, voteCredits: proposal.credits - (proposal.feedbackCredits ?? 0),
    feedbackCredits: proposal.feedbackCredits ?? 0, supporters: proposal.supporters, votingOpen,
    priorityPeriodId: cycleStart.slice(0, 7), priorityObservedAt: observedAt,
    ...(release ? { releasedVersion: release.version, releaseLink: { rel: 'release', href: release.notesUrl } } : {}),
  };
}

function sortPublicProposals(items: Proposal[], sort: unknown) {
  const byDate = (a?: string, b?: string) => Date.parse(b ?? '') - Date.parse(a ?? '');
  const newest = (a: Proposal, b: Proposal) => byDate(a.publishedAt, b.publishedAt) || a.id.localeCompare(b.id);
  const compare = (a: Proposal, b: Proposal) => {
    switch (sort) {
      case 'newest': return newest(a, b);
      case 'updated': return byDate(a.updatedAt, b.updatedAt) || newest(a, b);
      case 'most_supporters': return (b.supporters ?? 0) - (a.supporters ?? 0) || newest(a, b);
      case 'fewest_credits': return Number(b.votingOpen) - Number(a.votingOpen) ||
        (a.totalCredits ?? 0) - (b.totalCredits ?? 0) || newest(a, b);
      default: return (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
        (b.totalCredits ?? 0) - (a.totalCredits ?? 0) || newest(a, b);
    }
  };
  return items.sort(compare);
}

export function filterPublicProposals(items: Proposal[], query: Groups['query']) {
  const { projectId, delivery, state, topic, changedSince, q, votable, sort = 'priority' } = query;
  const search = typeof q === 'string' ? q.trim().toLowerCase() : '';
  const matches = items.filter(row =>
    (!projectId || row.projectId === projectId) &&
    (delivery !== 'active' || activeStates.has(row.state)) &&
    (delivery !== 'delivered' || row.state === 'delivered' && row.releaseLink) &&
    (!state || row.state === state) && (!topic || row.topic === topic) &&
    (!changedSince || Date.parse(row.updatedAt ?? '') >= Date.parse(String(changedSince))) &&
    (votable === undefined || row.votingOpen === votable) &&
    (!search || [row.title, row.summary, row.document].some(value => value?.toLowerCase().includes(search))));
  return sortPublicProposals(matches, sort);
}

export function publicProposalReaders(
  store: Pick<KernelContext['store'], 'listTeamProposalRanking' | 'listLatestPublicProposalEditions' | 'listPublicProposalEditions'>, projectId: string | undefined, now = () => new Date(),
  extraProjects: readonly string[] = [],
) {
  const projects = new Set([...(projectId ? [projectId] : []), ...extraProjects]);
  async function read(at = now(), project = projectId) {
    if (!project || !projects.has(project)) return [];
    const { cycleStart } = developmentCycle(at);
    const [ranked, editions] = await Promise.all([
      store.listTeamProposalRanking(project, cycleStart), store.listLatestPublicProposalEditions(project),
    ]);
    const latest = new Map(editions.map(({ proposalId, edition }) => [proposalId, edition]));
    const items = ranked.map(row => {
      const projected = publicProposal(project, row, cycleStart, at.toISOString());
      const edition = latest.get(row.id);
      return edition ? withEdition(projected, edition) : projected;
    });
    // The retained ranking includes closed and delivered work. Only open proposals receive a rank.
    const eligible = items.filter(row => row.votingOpen)
      .sort((a, b) => (b.totalCredits ?? 0) - (a.totalCredits ?? 0) || (b.supporters ?? 0) - (a.supporters ?? 0) ||
        Date.parse(a.publishedAt ?? '') - Date.parse(b.publishedAt ?? '') || a.id.localeCompare(b.id));
    eligible.forEach((row, index) => { row.rank = index + 1; });
    return items;
  }

  async function across(project?: string) {
    if (project) return read(now(), project);
    return (await Promise.all([...projects].map(id => read(now(), id)))).flat();
  }

  return {
    read,
    operations: {
      async listProposals({ query }: Groups) {
        const { cursor, limit = 30, ...filters } = query;
        const matches = filterPublicProposals(await across(typeof filters.projectId === 'string' ? filters.projectId : undefined), filters);
        return paginateById(matches.map(compactProposal), Number(limit), cursor as string | undefined,
          ['public-proposals', Object.entries(filters).sort()]);
      },
      async getProposal({ path, query }: Groups) {
        const proposal = (await across()).find(row => row.id === path.proposalId);
        if (!proposal || !query.revisionId || query.revisionId === proposal.currentEditionId) return proposal;
        const editions = await store.listPublicProposalEditions(proposal.projectId, proposal.id);
        const edition = editions.find(row => row.id === query.revisionId);
        if (edition && editions[0]) return withEdition(proposal, editions[0], edition);
      },
      async listProposalRevisions({ path, query }: Groups) {
        const proposal = (await across()).find(row => row.id === path.proposalId);
        if (!proposal) return;
        const { cursor, limit = 30 } = query;
        const revisions = await store.listPublicProposalEditions(proposal.projectId, proposal.id);
        return paginateById(revisions.map(editionMetadata), Number(limit), cursor as string | undefined,
          ['proposal-editions', proposal.projectId, path.proposalId]);
      },
    },
  };
}
