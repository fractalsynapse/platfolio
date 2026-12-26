import { randomUUID } from 'node:crypto';
import { SupportIssueRequestError, type SupportAgentStore, type SupportCase, type SupportIssue, type SupportIssueRepository,
  type SupportReportRecord } from '@platfolio/contracts';
import type { RequestBodyOf, SupportProposal } from '@platfolio/api-contract/generated/types';

type Approval = RequestBodyOf<'publishSupportProposal'>;
type Decision = { case: SupportCase } | { reason: 'review' | 'issue-missing' | 'issue-pending' | 'repository-changed' };
const common = new Set('about after also could does from have into just like only same than that them then they this want what when where which while will with would your'.split(' '));

function terms(text: string): string[] {
  return [...new Set((text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
    .filter(word => !common.has(word)).map(word => word.replace(/(?<=\p{L}{4})s$/u, '')))];
}

function similarity(left: readonly string[], right: readonly string[]) {
  const rightSet = new Set(right);
  const shared = left.filter(value => rightSet.has(value)).length;
  return shared >= 3 ? shared / (left.length + rightSet.size - shared) : 0;
}

function choose<T>(choices: readonly T[], score: (choice: T) => number) {
  const ranked = choices.map(choice => ({ choice, score: score(choice) })).filter(row => row.score >= 0.36)
    .sort((a, b) => b.score - a.score);
  const [first, second] = ranked;
  return {
    match: first && first.score >= 0.66 && first.score - (second?.score ?? 0) >= 0.15 ? first.choice : undefined,
    ambiguous: ranked.length !== 0,
  };
}

function eligible(report: SupportReportRecord) {
  return (report.type === 'issue' || report.type === 'idea') &&
    (report.status === 'received' || report.status === 'under-review');
}

function related(report: SupportReportRecord, cases: readonly SupportCase[], repositoryId: number) {
  const input = terms(report.message);
  return choose(cases.filter(record => record.repositoryId === repositoryId && record.type === report.type),
    record => similarity(input, record.terms));
}

export async function linkPublishedSupportCase(store: SupportAgentStore, report: SupportReportRecord,
  cases: readonly SupportCase[], repositoryId: number): Promise<SupportReportRecord> {
  if (!eligible(report) || report.proposal || report.published) return report;
  const { match } = related(report, cases, repositoryId);
  if (!match?.publishedAt) return report;
  return await linkReport(store, report, match);
}

export async function linkReport(store: SupportAgentStore, report: SupportReportRecord, canonical: SupportCase) {
  if (report.published || (report.proposalRef === canonical.id && report.proposal && !canonical.publishedAt)) return report;
  const lastChange = report.history.at(-1)?.at ?? report.submittedAt;
  const linked: SupportReportRecord = { ...report, proposalRef: canonical.id, proposal: canonical.approved,
    revision: report.revision + 1, ...(canonical.publishedAt ? {
      status: 'proposed', published: true,
      history: [...report.history, { id: randomUUID(), by: 'maintainer',
        at: canonical.publishedAt > lastChange ? canonical.publishedAt : lastChange, status: 'proposed' }],
    } : {}) };
  if (await store.saveSupportReport(linked, report.revision)) return linked;
  return (await store.getSupportReport(report.projectId, report.id)) ?? report;
}

function markerFor(record: SupportCase) {
  return '<!-- platfolio-support:' + record.marker + ' -->';
}

export async function approveSupportCase(store: SupportAgentStore, tracker: SupportIssueRepository, report: SupportReportRecord,
  input: Approval, publish: (record: SupportCase) => Promise<SupportProposal | undefined>): Promise<Decision> {
  const cases = await store.listSupportCases(report.projectId);
  const exact = cases.find(record => record.id === report.proposalRef);
  if (exact && exact.repositoryId !== tracker.id) return { reason: 'repository-changed' };
  const byIssueNumber = (number: number) => cases.find(record => record.repositoryId === tracker.id &&
    record.issue.state === 'linked' && record.issue.number === number);
  const approved = { title: input.title.trim(), summary: input.summary.trim() };
  const local = choose(cases.filter(record => record.repositoryId === tracker.id && record.type === report.type),
    record => Math.max(similarity(terms(report.message), record.terms), similarity(terms(approved.title), terms(record.approved.title))));
  const selected = exact ?? (input.issueNumber ? byIssueNumber(input.issueNumber) : local.match);
  if (!selected && !input.issueNumber && !input.distinct && local.ambiguous) return { reason: 'review' };

  if (exact && input.issueNumber && (exact.issue.state !== 'linked' || exact.issue.number !== input.issueNumber)) {
    return { reason: 'review' };
  }
  if (selected) {
    const linked = await linkReport(store, report, selected);
    if (linked.proposalRef !== selected.id || linked.status === 'closed') return { reason: 'review' };
    report = linked;
  }
  let canonical = selected;
  if (canonical?.issue.state !== 'linked') {
    const resolution = await tracker.use(async issues => {
      if (!canonical) {
        const chosen = input.issueNumber ? await issues.get(input.issueNumber) : undefined;
        if (input.issueNumber && !chosen) return { reason: 'issue-missing' } as const;
        const found = chosen ? { match: chosen, ambiguous: false } : choose((await issues.list()).filter(item => item.open),
          item => Math.max(similarity(terms(input.issueTitle ?? approved.title), terms(item.title)),
            similarity(terms((input.issueTitle ?? approved.title) + ' ' + (input.issueBody ?? approved.summary)),
              terms(item.title + ' ' + item.body.slice(0, 4000)))));
        if (!found.match && !input.distinct && found.ambiguous) return { reason: 'review' } as const;
        const mapped = found.match && byIssueNumber(found.match.number);
        if (mapped) return { case: mapped };
        const match = found.match;
        const pending = match && cases.find(record => record.repositoryId === tracker.id &&
          record.issue.state === 'creating' && match.body.includes(markerFor(record)));
        if (pending && match) {
          const recovered: SupportCase = { ...pending, issue: { state: 'linked', number: match.number } };
          await store.saveSupportCase(recovered);
          return { case: recovered };
        }
        canonical = { projectId: report.projectId, id: report.proposalRef, repositoryId: tracker.id,
          marker: randomUUID(), ...(tracker.repository ? { repository: tracker.repository } : {}), type: report.type, terms: terms(report.message), approved,
          ...(input.issueTitle ? { issueTitle: input.issueTitle } : {}),
          ...(input.issueBody ? { issueBody: input.issueBody } : {}),
          issue: found.match ? { state: 'linked', number: found.match.number } : { state: 'unstarted' } };
        await store.saveSupportCase(canonical);
      }
      if (canonical.issue.state === 'linked') return { case: canonical };
      const marker = markerFor(canonical);
      let verified: SupportIssue | undefined;
      if (canonical.issue.state === 'creating') {
        const matches = (await issues.list()).filter(item => item.body.includes(marker));
        if (matches.length !== 1) return { reason: 'issue-pending' } as const;
        verified = matches[0];
      } else {
        const prepared: SupportCase = { ...canonical, issue: { state: 'creating' } };
        await store.saveSupportCase(prepared);
        try {
          const created = await issues.create({
            title: prepared.issueTitle ?? prepared.approved.title,
            summary: prepared.issueBody ?? prepared.approved.summary,
          }, marker);
          verified = await issues.get(created.number);
        } catch (error) {
          if (error instanceof SupportIssueRequestError && error.definitelyRejected) {
            await store.saveSupportCase(canonical);
            throw error;
          }
        }
      }
      if (!verified?.body.includes(marker)) return { reason: 'issue-pending' } as const;
      const linked: SupportCase = { ...canonical, issue: { state: 'linked', number: verified.number } };
      await store.saveSupportCase(linked);
      return { case: linked };
    });
    if ('reason' in resolution) return resolution;
    canonical = resolution.case;
  }
  if (!canonical.repository && tracker.repository) {
    canonical = { ...canonical, repository: tracker.repository };
    await store.saveSupportCase(canonical);
  }
  // Save the report's selection before retrying either external operation.
  const stagedReport = await linkReport(store, report, canonical);
  if (stagedReport.proposalRef !== canonical.id || stagedReport.status === 'closed') return { reason: 'review' };
  if (!canonical.publishedAt) {
    const projection = await publish(canonical);
    if (!projection) throw new Error('The hub did not confirm the support proposal');
    canonical = { ...canonical, publishedAt: projection.publishedAt };
    await store.saveSupportCase(canonical);
  }
  await linkReport(store, stagedReport, canonical);
  return { case: canonical };
}
