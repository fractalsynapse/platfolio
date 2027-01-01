import {recordDecision} from './decisions.ts';
import type {World} from '../entities/world.ts';

export const transfers={
  original:['edition-receipt','edition-retained'],
  'private-denied':['edition-private','edition-private-blocked'],
  'origin-down':['edition-public','edition-public-blocked'],
  'copy-verified':['edition-public','edition-offline'],
  'recovered':['edition-public-blocked','edition-offline'],
} as const;
export type Transfer=keyof typeof transfers;
export const copyId=(event:Transfer)=>event==='original'?'field-021':'field-023';
export const receiptPath=(event:Transfer)=>'/dashboard/teams/product-engineering/marketplace/acquisitions/'+copyId(event);

export function registryObservation(w:World,event:Transfer) {
  const c=w.change;
  const key=copyId(event);
  const item=w.editions.receipts.find(r=>r.id===key);
  const copy=w.editions.retained.get(key);
  const team='product-engineering';
  const privateSource=event==='private-denied';
  const repository=(privateSource?'private.studio.example':'registry.example')+'/'+key;
  if (!Object.hasOwn(transfers,event) || w.scenario!==transfers[event][0] ||
      w.installation.id!=='studio' || w.session.installationId!==w.installation.id ||
      !w.teams.some(t=>t.id===team && t.role==='owner') || w.editions.teamId!==team ||
      item?.teamId!==team || item.releaseId!==(event==='original'?'0.2.1':'0.2.3') || item.platformTitle!=='Field Notes' ||
      item.pin.images?.[0]?.repository!==repository || !item.pin.digest || !item.pin.recipeDigest ||
      copy?.receiptId!==item.id || copy.releaseId!==item.releaseId || copy.status!=='copying' || copy.pin ||
      c?.plan.id!=='retain-'+key || c.plan.action!=='retain_release' || c.plan.scope.teamId!==team ||
      c.plan.scope.installationId!==w.installation.id || !c.decision || !('record' in c.decision) ||
      c.decision.back!==receiptPath(event) || c.operation?.id!==c.plan.id || c.operation.planId!==c.plan.id ||
      c.operation.action!==c.plan.action || c.operation.state!=='applying') return false;
  if (privateSource || event==='origin-down') {
    recordDecision(c,c.decision,'failed',privateSource?'Private registry denied the scoped pull.':'Public registry unavailable.');
    copy.status='failed';
    copy.evidence=[{source:'provider',observedAt:c.time,result:'failed',freshness:'current',reference:'The upstream image could not be read.'}];
  } else {
    recordDecision(c,c.decision,'verifying');
    recordDecision(c,c.decision,'succeeded');
    copy.evidence=[{source:'provider',observedAt:c.time,result:'verified',freshness:'current',reference:'Recipe and image digests match.'}];
  }
  return true;
}
