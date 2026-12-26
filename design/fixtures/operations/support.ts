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
  if (!['getEmbed','configureEmbed','listProposalDrafts','draftProposal','getProposalDraft','reviseProposalDraft'].includes(operation)) return;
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
    case 'reviseProposalDraft':
      if (!draft) return missing;
      if (request.headers.get('if-match')!=='"'+w.revision+'"') return problem(412,'Reload this draft before saving.');
      draft.content=body as unknown as Model['ProposalWrite'];
      draft.revision=(draft.revision??0)+1;
      return ok(draft);
  }
}
