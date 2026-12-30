import {receipt} from './receipt.ts';
import type { World } from './world.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import { history } from './deployments.ts';

// Filter by event category here. The shared web adapter applies the app and environment filters.
export function activity(w: World, team: Model['Team'], type: string | null) {
  const events: Model['Event'][] = [];
  const event=receipt(w);
  if (event?.target.teamId===team.id) events.push(event);
  const origin = w.installation.origin;
  const teamPath = origin + '/dashboard/teams/' + team.slug;
  const change = w.change;
  for (const row of history(w.deployments.entries,change,team.id)) {
    const app = w.apps.find(a=>a.id===row.scope.appId);
    if (!app || !row.summary) continue;
    const { id,scope:target,state,summary } = row;
    const recordedAt = summary.updatedAt;
    const build = summary.change==='build_source';
    const category = build?'build':'deployment';
    const path = teamPath+'/apps/'+app.slug+'/environments/'+target.environment+'/deployments/'+id;
    const link = {rel:'deployment',href:path};
    if (!row.review) {
      const verified = state==='succeeded';
      const suffix = verified?'verified':state==='failed'?'blocked':state==='uncertain'?'unconfirmed':
        state==='cancelled'?'cancelled':'requested';
      const action = build?'Source build':summary.change==='redeploy'?'Redeploy':'Deployment';
      const evidence = verified && row.evidence.find(e=>e.result==='verified' && e.source===(build?'registry':'provider'));
      events.push({id:id+'-'+suffix,type:category+'_'+suffix,target,recordedAt,link,
        summary:action+' '+(suffix==='unconfirmed'?'needs confirmation':suffix),...(evidence && {evidence})});
    }
    if (change?.plan.id===id && change.approval) {
      if (change.operation && ['succeeded','failed','uncertain','cancelled'].includes(state)) {
        events.push({id:id+'-requested',type:'deployment_requested',target,recordedAt,
          summary:'Deployment requested',actor:w.session.subjectId,link});
      }
      events.push({id:id+'-approval',type:'plan_approved',target,recordedAt,
        summary:'Approved a change',actor:w.session.subjectId,
        ...(team.role==='owner' && {link:{rel:'plan',href:origin+'/dashboard/changes/'+id}})});
    }
  }
  if (w.installation.role==='hub' && team.id==='fractalsynapse') {
    for (const notification of w.notifications) {
      const {event} = notification;
      if (event.target.teamId===team.id) events.push({...event,type:'deployment_blocked'});
    }
    events.push({id:'connect',type:'connection_completed',target:{installationId:w.installation.id,teamId:team.id},
      recordedAt:'2026-12-24T15:15:00Z',summary:'Connection change completed',actor:w.session.subjectId});
  }
  return events.filter(event=>!type || event.type===type || event.type.startsWith(type+'_') ||
    (type==='approval' && event.type==='plan_approved'));
}
