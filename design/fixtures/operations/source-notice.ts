import {createHash} from 'node:crypto';
import type {World} from '../entities/world.ts';

const team='product-engineering';
const add='/dashboard/teams/'+team+'/apps/new?';
export const sourceNotices={
  'field-published':{label:'Inspect the published Field Notes release',path:add+'release=0.2.3',scenario:'app-acquire'},
  'field-purchased':{label:'Prepare the purchased Field Notes app',path:add+'receipt=field-021',scenario:'app-paid'},
  'starter-repository':{label:'Choose a repository for the acquired starter',path:add+'receipt=starter-010',scenario:'app-organization'},
  'starter-existing':{label:'Prepare an existing repository for the starter',path:add+'receipt=starter-010&destination=existing',scenario:'app-starter'},
} as const;
export type SourceNotice=keyof typeof sourceNotices;

function publication(w:World,event:SourceNotice) {
  if (!Object.hasOwn(sourceNotices,event) || w.scenario!=='app-choose' || w.installation.id!=='studio' ||
      w.installation.role!=='spoke' || w.session.installationId!==w.installation.id ||
      w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      !w.teams.some(t=>t.id===team && t.role==='owner') || w.writes.size) return;
  const starter=event.startsWith('starter-');
  const listing=starter?'starter-web':'field-notes';
  const subject=starter?'Starter Web':'Field Notes';
  const version=starter?'0.1.0':event==='field-published'?'0.2.3':'0.2.1';
  const release=w.editions.releases.find(r=>r.listingId===listing && r.id===version && r.status==='published');
  if (!release || !w.editions.listings.some(l=>l.id===listing && l.status==='published')) return;
  const row=w.editions.receipts.find(r=>r.teamId===team && r.platformTitle===subject && r.releaseId===version);
  if (event==='field-published') {
    if (row) return;
  } else if (!row || row.version!==version || !row.pin.digest || (starter ?
      row.id!=='starter-010' || row.pin.kind!=='source' || row.pin.sourceTag!=='v0.1.0' ||
      !w.access.byTeam.get(team)?.some(c=>c.id==='github' && c.status==='verified' && c.githubOrganization?.repositoryCreation)
      : row.id!=='field-021' || row.pin.kind!=='release' || row.orderId!=='PF-1048')) return;
  const reference=subject+' · '+version;
  const summary=row?row.id+' · '+(row.orderId??row.pin.sourceTag):'Published · acquisition required';
  const digest=createHash('sha256').update(JSON.stringify([team,event,release,row])).digest('hex');
  return {...sourceNotices[event],subject,scope:'Product Engineering',reference,summary,digest};
}

export function notifySource(w:World,event:SourceNotice) {
  if (w.appRecords.sourceMail) return false;
  const record=publication(w,event);
  if (!record) return false;
  w.appRecords.sourceMail=record.digest;
  return true;
}
export function sourceReceipt(w:World,event:SourceNotice) {
  const record=publication(w,event);
  if (record && record.digest===w.appRecords.sourceMail) return record;
}
