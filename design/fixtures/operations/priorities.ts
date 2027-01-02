import type { Model } from '../../nav/src/server/contracts.ts';
import { alerts, duplicate, guided } from '../entities/priorities.ts';
import type { World } from '../entities/world.ts';
import { ok, problem, denied, missing } from './response.ts';
import { projectSubscriptionBudget } from './project-credit-subscription.ts';

export function priorityOperation(w:World,operation:string,path:Record<string,string>,query:URLSearchParams,
  input:unknown,request:Request) {
  const {proposals,shortlist,allocations,editions}=w.priorities;
  const { teamId }=w.commerce;
  const reviewBudget=projectSubscriptionBudget(w,path.projectId ?? '');
  const budget=reviewBudget ?? w.commerce.budget;
  const byId=(id:string)=>proposals.find(p=>p.id===id);
  if (operation==='getProposal' || operation==='listProposalRevisions') {
    const selected=byId(path.proposalId!);
    if (!selected) return missing;
    const history=selected.id===guided?editions:[];
    if (operation==='listProposalRevisions') return ok({items:history});
    const revision=query.get('revisionId');
    if (!revision || revision===selected.currentEditionId) return ok(selected);
    const edition=history.find(item=>item.id===revision);
    return edition?ok({...selected,edition,document:'## Original proposal\n\nIdentify missing DNS records during custom domain setup.'}):missing;
  }
  const publicList=operation==='listProposals';
  if (!publicList) {
    if (path.projectId!==budget.projectId || path.teamId!==teamId || w.installation.role!=='hub') return missing;
    if (!w.teams.some(t=>t.id===teamId && t.role==='owner')) return denied;
  }
  if (reviewBudget?.projectId === 'shared-identity') {
    if (operation === 'getTeamBallot') return ok({budget,shortlistedCount:0,allocations:[]});
    if (operation === 'listTeamPriorityProposals') return ok({items:[],matchingCount:0,projectCount:0,topics:[]});
  }
  if (publicList || operation==='listTeamPriorityProposals') {
    const matches=proposals.filter(p=>
      (!publicList || (p.state==='delivered')===(query.get('delivery')==='delivered')) &&
      (!query.has('projectId') || query.get('projectId')===p.projectId) &&
      (!query.has('state') || query.get('state')===p.state) &&
      (!query.has('topic') || query.get('topic')===p.topic) &&
      (!query.has('changedSince') || Date.parse(p.updatedAt!)>=Date.parse(query.get('changedSince')!)) &&
      (query.get('view')!=='shortlisted' || shortlist.has(p.id)) &&
      (query.get('votable')!=='true' || p.votingOpen) &&
      (p.title+' '+p.summary).toLowerCase().includes((query.get('q')??'').toLowerCase()));
    matches.sort((a,b)=>{
      switch(query.get('sort')){
        case 'fewest_credits':return a.totalCredits!-b.totalCredits!;
        case 'most_supporters':return b.supporters!-a.supporters!;
        case 'updated':return b.updatedAt!.localeCompare(a.updatedAt!);
        case 'newest':return b.publishedAt!.localeCompare(a.publishedAt!);
        default:return b.totalCredits!-a.totalCredits!;
      }
    });
    const start=Number(query.get('cursor')??0);
    const end=start+Number(query.get('limit')??100);
    const cursor=end<matches.length?{nextCursor:String(end)}:{};
    const rows=matches.slice(start,end);
    if (publicList) return ok({items:rows,...cursor});
    return ok({items:rows.map(proposal=>({proposal,shortlisted:shortlist.has(proposal.id),
      directCredits:allocations.get(proposal.id)??0,convertedCredits:0})),...cursor,
      matchingCount:matches.length,projectCount:proposals.length,
      topics:[{id:'domains',label:'Domains'},{id:'recovery',label:'Recovery'}]});
  }
  const mode=w.scenario.replace(/^priorities-/,'');
  const personal=mode.startsWith('personal-');
  const proposalId=mode==='before-merge'?duplicate:guided;
  const stage=['stale','outdated'].includes(mode)?'stale':mode.endsWith('review')?'review':
    mode.endsWith('saved') || mode==='reallocated'?'saved':'edit';
  const pending:Model['TeamBallot']['draft']=['converted','personal-review','personal-saved','reallocate',
    'reallocation-review','reallocated','stale','edit','saved','outdated','vote-review','vote-saved','vote','before-merge'].includes(mode)?{
    proposalId,stage,source:personal?'personal':'team',personalCredits:w.priorities.personal,
    allocations:(personal?[proposalId]:[proposalId,alerts]).map(id=>({proposalId:id,
      credits:personal?1:stage==='review' || mode==='reallocate' ? (id===alerts?2:7) : allocations.get(id)??0})),
  }:undefined;
  const ballot=()=>ok({budget,shortlistedCount:shortlist.size,...(pending && {draft:pending}),
    allocations:[...allocations].map(([proposalId,credits])=>({proposalId,credits}))});
  if (operation==='getTeamBallot') return ballot();
  if (operation!=='setTeamBallot') return;
  const draft=input as Model['TeamBallotWrite'];
  if (request.headers.get('If-Match')!=='"'+w.revision+'"') return problem(412,'The team ballot changed. Refresh and review the current ballot.');
  if (draft.periodId!==budget.periodId) return problem(409,'The voting period has changed.');
  const selected=new Set(shortlist);
  const seen=new Set<string>();
  for (const {proposalId,shortlisted} of draft.shortlistChanges??[]) {
    if (!byId(proposalId) || seen.has(proposalId)) return problem(422,'Check the selected proposals.');
    seen.add(proposalId);
    if (shortlisted) selected.add(proposalId);
    else selected.delete(proposalId);
  }
  const changes=new Map<string,number>();
  let spent=0;
  for (const {proposalId,credits} of draft.allocations) {
    const row=byId(proposalId);
    if (!row || !selected.has(proposalId) || changes.has(proposalId) ||
       (!row.votingOpen && credits>(allocations.get(proposalId)??0))) return problem(422,'Review the shortlisted proposals and voting status.');
    changes.set(proposalId,credits);
    spent+=credits;
  }
  const available=budget.usable+budget.allocated;
  if (spent>available) return problem(422,'Reduce the credits to fit the team budget.');
  for (const row of proposals) {
    const before=allocations.get(row.id)??0;
    const after=changes.get(row.id)??0;
    row.totalCredits!+=after-before;
    row.voteCredits!+=after-before;
    row.supporters!+=Number(after>0)-Number(before>0);
  }
  shortlist.clear();
  selected.forEach(id=>shortlist.add(id));
  allocations.clear();
  changes.forEach((n,id)=>allocations.set(id,n));
  budget.allocated=spent;
  budget.usable=available-spent;
  budget.revision++;
  return ballot();
}
