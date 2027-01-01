import type {World} from '../entities/world.ts';
import {loseGrant} from './connections.ts';

const team='product-engineering';
const app=team+'-workbench';
export const repository='platfolio-fixtures/workbench';
export const requested='sha256:'+'4'.repeat(64);
export const serving='sha256:'+'9'.repeat(64);

export function buildEvidence(w:World,stage:'expired'|'authorized'|'built') {
  const grant=w.access.byTeam.get(team)?.find(row=>row.id==='github');
  const build=w.deployments.entries.find(row=>row.id==='example-build');
  const env=w.deployments.environments.get(app)?.find(row=>row.name==='staging');
  const expired=stage==='expired';
  const complete=stage==='built';
  return w.installation.id==='studio' && w.installation.role==='spoke' && w.session.installationId==='studio' &&
    w.session.subjectId==='adrian' && w.teams.some(t=>t.id===team && t.role==='owner') && !w.writes.size &&
    grant?.integrationId==='github' && grant.teamId===team && grant.status===(expired?'expired':'verified') &&
    grant.evidence?.source==='provider' && grant.evidence.result===(expired?'failed':'verified') &&
    grant.allowedResources?.length===1 && grant.allowedResources[0]===repository &&
    grant.usedBy?.some(r=>r.installationId==='studio' && r.teamId===team && r.appId===app && r.environment==='staging') &&
    build?.scope.teamId===team && build.scope.appId===app && build.scope.environment==='staging' &&
    build.scope.installationId==='studio' && build.summary?.change==='build_source' &&
    build.state===(complete?'succeeded':'failed') &&
    build.summary.blocker===(complete?undefined:'GitHub access expired. Applied 0.3.9 remains active.') &&
    build.evidence.some(e=>e.source==='ci' && e.result===(complete?'verified':'failed')) &&
    build.desired?.releaseId==='0.4.0' && build.desired.digest===requested &&
    build.applied?.releaseId==='0.3.9' && build.applied.digest===serving && env?.applied?.digest===serving;
}

export function observeBuild(w:World,event:string) {
  if (event==='expired') return loseGrant(w,'build') && buildEvidence(w,'expired');
  if (w.scenario!=='app-expired') return false;
  if (event==='authorized' && buildEvidence(w,'expired')) {
    const github=w.access.byTeam.get(team)!.find(c=>c.id==='github')!;
    github.status='verified';
    github.evidence!.result='verified';
    return buildEvidence(w,'authorized');
  }
  if (event==='built' && buildEvidence(w,'authorized')) {
    const build=w.deployments.entries.find(row=>row.id==='example-build')!;
    build.state='succeeded';
    delete build.summary!.blocker;
    delete build.operationId;
    for (const evidence of build.evidence) evidence.result='verified';
    return buildEvidence(w,'built');
  }
  return false;
}
