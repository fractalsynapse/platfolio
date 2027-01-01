import { isDeepStrictEqual } from 'node:util';
import { catalog } from '../../../viewer/catalog/index.ts';
import type { World } from '../../../fixtures/entities/world.ts';

const base='dashboard-teams-fractalsynapse-spokes-';
// These are the three pairs already explicitly grouped as a single plan
// or receipt by the design contract. Never infer aliases by matching pixels.
const pairs={
  create:['new-integration-launch-review-71db9876','new-server-runner-review-fc87d0b1'],
  update:['studio-lab-server-runner-update-b191caa8','studio-sandbox-integration-update-review-a45a875d'],
  apply:['new-integration-launch-verified-9223346d','product-engineering-integration-launch-verified-37ef99c3'],
};
type Step=keyof typeof pairs|'railway';
// Only a separate owner notification may prove the historical second item.
export function launchHistoryPair(key:string,id:string,matches:string[]) {
  const step=key==='launch-placement'?'create':key==='launch-verified'?'apply':undefined;
  return !!step && matches[1]===id && workspacePair(step,matches[0]!,matches);
}

export function workspacePair(step:Step,target:string,matches:string[]) {
  const pair=pairs[step==='railway'?'update':step].map(key=>base+key);
  return target===pair[step==='railway'?1:0] && isDeepStrictEqual(matches,pair) &&
    catalog.comparisons.some(group=>group.states.some(row=>isDeepStrictEqual(row,pair)));
}

export function workspaceWrites(step:Step) {
  if (step==='apply') return ['POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest '];
  return [step==='create'
    ? 'POST planSpokeChange 201 action,hostingConnectionId,name,packageReleaseId,providerWorkspace '
    : 'POST planSpokeChange 201 action,expectedReleaseId,packageReleaseId,spokeId '];
}

export function workspaceProof(w:World, step:Step) {
  const update=step==='update' || step==='railway';
  const change=w.change;
  const plan=change?.plan;
  const scope=plan?.scope;
  const workspace=w.spokes.filter(s=>s.id==='studio-sandbox');
  if (!change || !plan || !scope || w.installation.role!=='hub' ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') ||
      plan.id!==(update?'update':'launch')+'-studio-sandbox' ||
      plan.action!==(update?'update':'launch')+'_private_workspace' ||
      !isDeepStrictEqual(scope,{installationId:w.installation.id,teamId:'fractalsynapse',spokeId:'studio-sandbox'}) ||
      plan.approval!=='human' || plan.blockers.length || plan.proposed?.releaseId!=='studio-next' ||
      plan.proposed.digest!=='sha256:'+'3'.repeat(64) || plan.proposed.sourceCommit!=='b'.repeat(40) ||
      plan.changes[0]!=='Install Platfolio 0.1.3 in internal-platfolio.') return false;
  if (step!=='apply') return !change.operation && !change.approval && (update
    ? workspace.length===1 && workspace[0]?.packageReleaseId==='studio-release' && workspace[0].state==='succeeded'
    : workspace.length===0);
  return workspace.length===1 && workspace[0]?.packageReleaseId==='studio-next' &&
    workspace[0].state==='succeeded' && workspace[0].site==='https://studio-sandbox.studio.example' &&
    change.approval?.digest===plan.digest && change.approval.planId===plan.id &&
    change.operation?.state==='succeeded' && !change.operation.blockers.length &&
    change.operation.planId===plan.id && isDeepStrictEqual(change.operation.scope,scope);
}

export function retainedReceipt(step:'ready'|'retained',target:string,matches:string[]) {
  const prefix='dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-021-';
  const pair=[prefix+'previously-acquired-ada8b1df',prefix+'ready-c46dbb2d'];
  return target===pair[step==='ready'?1:0] && isDeepStrictEqual(pair,matches) &&
    catalog.comparisons.some(group=>group.states.some(state=>isDeepStrictEqual(state,pair)));
}

export function olderPinReview(w:World) {
  const change=w.change;
  const plan=change?.plan;
  const sites=w.spokes.filter(row=>row.id==='studio-sandbox');
  return w.installation.role==='hub' && w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') &&
    sites.length===1 && sites[0]?.packageReleaseId==='studio-next' && sites[0].state==='succeeded' &&
    sites[0].site==='https://sandbox.studio.example' &&
    plan?.id==='update-studio-sandbox' && plan.action==='update_private_workspace' &&
    plan.scope.teamId==='fractalsynapse' && plan.scope.spokeId==='studio-sandbox' &&
    plan.approval==='human' && plan.proposed?.releaseId==='studio-release' &&
    plan.proposed.digest==='sha256:'+'2'.repeat(64) && plan.proposed.sourceCommit==='a'.repeat(40) &&
    plan.changes[0]==='Install Platfolio 0.1.2 in internal-platfolio.' && !change?.operation && !change?.approval;
}
