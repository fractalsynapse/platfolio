import {recordDecision} from './decisions.ts';
import type {World} from '../entities/world.ts';

export const transfers={
  'private-denied':['edition-private','edition-private-blocked'],
  'origin-down':['edition-public','edition-public-blocked'],
  'copy-verified':['edition-public','edition-offline'],
  'recovered':['edition-public-blocked','edition-offline'],
} as const;
export type Transfer=keyof typeof transfers;
export const receiptPath='/dashboard/teams/product-engineering/marketplace/acquisitions/field-023';

export function registryObservation(w:World,event:Transfer) {
  const c=w.change;
  const item=w.editions.receipts.find(r=>r.id==='field-023');
  const copy=w.editions.retained.get('field-023');
  const team='product-engineering';
  const privateSource=event==='private-denied';
  const repository=(privateSource?'private.studio.example':'registry.example')+'/field-023';
  if (!Object.hasOwn(transfers,event) || w.scenario!==transfers[event][0] ||
      w.installation.id!=='studio' || w.session.installationId!==w.installation.id ||
      !w.teams.some(t=>t.id===team && t.role==='owner') || w.editions.teamId!==team ||
      item?.teamId!==team || item.releaseId!=='0.2.3' || item.platformTitle!=='Field Notes' ||
      item.pin.images?.[0]?.repository!==repository || !item.pin.digest || !item.pin.recipeDigest ||
      copy?.receiptId!==item.id || copy.releaseId!==item.releaseId || copy.status!=='copying' || copy.pin ||
      c?.plan.id!=='retain-field-023' || c.plan.action!=='retain_release' || c.plan.scope.teamId!==team ||
      c.plan.scope.installationId!==w.installation.id || !c.decision || !('record' in c.decision) ||
      c.decision.back!==receiptPath || c.operation?.id!==c.plan.id || c.operation.planId!==c.plan.id ||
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
