import type {World} from '../entities/world.ts';
const base='/dashboard/teams/fractalsynapse/connections/server-runners/';
export const fleetMail={
  'fleet-checking':{label:'Check the first heartbeat from studio-node-01',scenario:'runner-checking',path:base+'studio-node-01',
    destination:'dashboard-teams-fractalsynapse-connections-server-runners-checking-d968d6fc',detail:'Waiting for verified heartbeat',operation:'GET getServerRunner 200  '},
  'fleet-offline':{label:'Inspect lost contact with studio-node-01',scenario:'runner-offline',path:base+'studio-node-01',
    destination:'dashboard-teams-fractalsynapse-connections-server-runners-offline-ebbc9432',detail:'Runner unreachable',operation:'GET getServerRunner 200  '},
  'fleet-registration':{label:'Review the pending rejection of studio-node-02',scenario:'runner-inventory',path:base+'registrations/studio-node-02?reject=1',
    destination:'dashboard-teams-fractalsynapse-connections-server-runners-reject-ae9787c0',detail:'studio-node-02',operation:'GET getServerRunnerRegistration 200  '},
  'fleet-expiry':{label:'Review the expiring Studio certificate',scenario:'fleet',path:base+'certificates',
    destination:'server-fleet-certificates-preview',detail:'Runner certificates',operation:'GET listSharedServerFleetCertificates 200  view'},
  'fleet-delegation':{label:'Review Studio access for Product Engineering',scenario:'fleet',path:base+'reviews/delegate',
    destination:'server-fleet-review-preview',detail:'studio · product-engineering',operation:'GET getSharedServerFleetPlan 200  '},
  'fleet-update':{label:'Inspect the requested Studio fleet version',scenario:'fleet',path:base+'updates/update',
    destination:'server-fleet-update-preview',detail:'Desired Server release 1.0.0',operation:'GET getSharedServerFleetRollout 200  '},
  'fleet-rollout':{label:'Review the completed Studio rollout',scenario:'fleet',path:base+'rollouts/studio',
    destination:'server-runner-rollout-preview',detail:'Server rollout',operation:'GET getServerRunnerRollout 200  '},
} as const;
type Key=keyof typeof fleetMail;
export function fleetNotice(key:string):key is Key {return Object.hasOwn(fleetMail,key);}

// Independent monitoring snapshots. The live inventory in the originating session stays mounted.
export function fleetRecord(w:World,key:Key) {
  const f=w.fleet;
  const node=f.runners[0];
  if (w.scenario!==fleetMail[key].scenario || node?.id!=='studio-node-01' || node.scope.teamId!=='fractalsynapse' ||
      node.scope.hubId!=='hub' || node.bindingRevision!==1 || node.host.workspaceDomain!=='studio.example' ||
      node.keyFingerprint!=='SHA256:'+'a'.repeat(43)) return;
  switch(key) {
    case 'fleet-checking':
    case 'fleet-offline':
      if (node.state===key.slice(6) && !node.lastHeartbeatAt && !node.canLaunch)
        return node.id+' · '+node.state+' · launch disabled';
      break;
    case 'fleet-registration': {
      const r=f.registration;
      if (r.runnerId==='studio-node-02' && r.scope.teamId===node.scope.teamId && r.scope.hubId==='hub' &&
          r.host.hostname===r.runnerId && r.state==='pending' && r.reviewDigest==='sha256:'+'a'.repeat(64) &&
          r.keyFingerprint==='SHA256:'+'b'.repeat(43)) return r.runnerId+' · '+r.keyFingerprint;
      break;
    }
    case 'fleet-expiry': {
      const cert=f.certificates.items[0];
      if (cert?.runnerId===node.id && cert.hostname===node.host.workspaceDomain && cert.status==='expiring' &&
          cert.renewal==='manual_hub' && f.certificates.expiresThrough==='2027-01-25T15:24:00Z')
        return cert.hostname+' · expiring by 25 January 2027';
      break;
    }
    case 'fleet-delegation': {
      const {intent,planId,detailsDigest}=f.details;
      if (planId==='delegate' && f.plan.id===planId && f.plan.digest===detailsDigest &&
          f.plan.scope.teamId===node.scope.teamId && f.plan.approval==='human' && !f.approval && !f.job &&
          intent.action==='offer_delegation' && intent.consumer?.installationId==='studio' &&
          intent.consumer.teamId==='product-engineering' && intent.expectedRevision===f.inventory.revision)
        return 'Studio · Product Engineering · awaiting approval';
      break;
    }
    case 'fleet-update': {
      const release=f.update.desiredRelease;
      if (f.update.id==='update' && f.update.servers[0]?.id===node.id && release.integrationReleaseId==='server-1' &&
          release.version==='1.0.0' && release.bundleDigest===f.inventory.desiredRelease?.bundleDigest)
        return node.id+' · '+release.version+' · '+release.bundleDigest;
      break;
    }
    case 'fleet-rollout': {
      const {targets,scope,state,id,currentWave}=f.rollout;
      if (scope.teamId===node.scope.teamId && scope.installationId==='hub' && id==='studio' && currentWave===1 &&
          state==='succeeded' && targets.length===1 && targets[0]?.state==='ready' && targets[0].target.targetId===node.id)
        return 'Wave 1 · studio-node-01 · ready';
    }
  }
}

export function fleetMessage(source:World,target:World,key:Key,origin:string) {
  const record=fleetRecord(target,key);
  if (!record || source.scenario!=='hub' || source===target || [source,target].some(w=>
      w.session.installationId!=='hub' || w.installation.role!=='hub' || w.installation.id!=='hub' ||
      w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') || w.writes.size))
    return new Response(null,{status:409});
  const {path,label}=fleetMail[key];
  return new Response(`<!doctype html><html lang="en"><title>Server activity</title><main>
    <h1>Fractal Synapse · Server activity</h1><p>To adrian@studio.example</p>
    <p>${record}</p><a href="${origin+path}">${label}</a></main></html>`,
    {headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
}
