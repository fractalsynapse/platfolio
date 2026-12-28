import { submittedDecision } from './decisions.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { ok, missing, denied, problem } from './response.ts';

const site = 'https://studio.example';
const starter = 'https://starter.studio.example';
export function support(revised:boolean) {
  const embed:Model['EmbedConfig']={projectId:'platfolio',embedUrl:site+'/embed/support/platfolio/submit',
    allowedOrigins:[site],approvedOrigins:[site,starter],requiredOrigins:[site],registrationRequired:true,revision:1};
  const drafts:Model['ProposalDraft'][]=[{id:'dp-014',status:'draft',revision:revised?2:1,content:{
    title:'Keep verified DNS status when reopening Domains',
    problem:'Reopening Domains can briefly replace verified DNS with a pending status.',
    outcome:revised?'Show the last verified result with a refresh indicator and a retry action.':'Keep the last verified result visible while refreshing domain status.',feedbackIds:['dns-refresh'],evidenceIds:[]}}];
  return {embed,drafts};
}

export function supportOperation(w:World,operation:string,path:Record<string,string>,body:Record<string,string>,request:Request) {
  if (!['getEmbed','configureEmbed','listProposalDrafts','draftProposal','getProposalDraft','reviseProposalDraft','planProposalDecision'].includes(operation)) return;
  if (path.projectId!=='platfolio' || path.teamId!=='fractalsynapse') return missing;
  if (!w.teams.some(t=>t.id===path.teamId && t.role==='owner')) return denied;
  const {embed,drafts}=w.support;
  const draft=drafts.find(d=>d.id===path.draftId);
  switch(operation) {
    case 'getEmbed': return ok(embed);
    case 'configureEmbed': {
      if (Number(body.revision)!==embed.revision) return problem(409,'Reload the current sites before saving.');
      const origins=body.allowedOrigins as unknown as string[];
      if (origins.some(origin=>!embed.approvedOrigins?.includes(origin))) return problem(422,'Select an approved site.');
      embed.allowedOrigins=[...new Set([site,...origins])];
      embed.revision++;
      return ok(embed);
    }
    case 'listProposalDrafts': return ok({items:drafts});
    case 'getProposalDraft': return ok(draft);
    case 'draftProposal': {
      const created:Model['ProposalDraft']={id:'draft-'+w.revision,status:'draft',revision:1,content:body as unknown as Model['ProposalWrite']};
      drafts.unshift(created);
      return ok(created,201);
    }
    case 'planProposalDecision': {
      const item=drafts.find(row=>row.id===body.draftId);
      if (!item || item.status==='closed') return missing;
      const revision=Number(body.revision);
      if (revision!==item.revision) return problem(409,'Review the latest revision before deciding.');
      const choice=body.disposition as Model['ProposalDecision']['disposition'];
      const [label,status]=({
        approve_local:['Approve for local review','approved_local'],publish_for_voting:['Publish for voting','published'],
        defer:['Defer proposal','deferred'],close:['Close draft','closed'],merge:['Merge proposal','closed'],
        revise_public:['Publish a new edition','published'],
      } as const)[choice];
      if (choice==='merge' && !body.canonicalProposalId) return problem(422,'Select a proposal to merge into.');
      if (status==='published' && !body.publicSummary) return problem(422,'Write a public summary before publishing.');
      w.change=submittedDecision(w.installation,'2026-12-26T15:24:00Z',{
        id:'proposal-'+item.id+'-'+revision+'-'+choice,scope:{installationId:w.installation.id,teamId:path.teamId!},
        action:'review_proposal_'+choice,back:'/dashboard/teams/fractalsynapse/support/platfolio/drafts/'+item.id,
        record:{target:item.content.title,submit:label,proof:'Draft status updated to '+status,
          changes:[label+' · Revision '+revision,body.publicSummary||'Keep the original feedback and attachments private.']},
        current:()=>item.revision===revision,complete:()=>{
          item.status=status;
          item.revision=revision+1;
          if (status==='published') item.publicProposalId??='public-'+item.id;
        }});
      return ok(w.change.plan,201);
    }
    case 'reviseProposalDraft':
      if (!draft) return missing;
      if (request.headers.get('if-match')!=='"'+w.revision+'"') return problem(412,'Reload this draft before saving.');
      draft.content=body as unknown as Model['ProposalWrite'];
      draft.revision=(draft.revision??0)+1;
      return ok(draft);
  }
}
