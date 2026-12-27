import { appConfiguration } from '../operations/apps.ts';
import type { World } from '../entities/world.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import { app as defaultName, email, id, otherUser, teamSlug } from './states.ts';
import type { Draft } from './draft.ts';

const appId=teamSlug+'-research-library';
const environment='production';
const key=appId+'/'+environment;

// Seed once, when the installation succeeds or a reviewer enters a later
// state directly. Search, the team inventory and configuration all use it.
export function installedApp(world:World, draft:Draft, screen:string) {
  const {settings}=world.appRecords;
  const saved=settings.get(key);
  if (saved) return saved;
  const app:Model['App']={
    id:appId,slug:'research-library',teamId:teamSlug,kind:'hosted_application',state:'running',
    displayName:draft.fields['app:app-name']?.value ?? defaultName,
    environments:draft.fields['app:environment']?.value==='production-staging'?[environment,'staging']:[environment],
  };
  world.apps.push(app);
  world.deployments.environments.set(appId,app.environments.map(name=>({
    name,state:'healthy',applied:{kind:'release',releaseId:'0.1.0',digest:'sha256:'+'1'.repeat(64),recipeDigest:'sha256:'+'2'.repeat(64)},
    evidence:[{source:'application',freshness:'current',result:'verified',observedAt:'2026-12-26T15:24:00Z'}],
  })));
  const record=appConfiguration('managed',app,environment);
  record.access.roles=['administrator','member'];
  record.access.defaultRole='member';
  record.access.callback='https://research.example.test/auth/callback';
  record.delegation.deploymentId='research-library-production';
  const first=draft.fields['app:administrator']?.value;
  if (first!== '') record.grants.push({id:'owner',address:first ?? email,role:'administrator',
    status:first?'pending':'active',delivery:first?'sent':'unknown'});
  if (screen!==id('removed')) record.grants.push({id:'member',address:otherUser,role:'member',status:'active',delivery:'unknown'});
  if (screen===id('invited')) record.grants.push({id:'example-guest',address:'sam@example.test',role:'member',status:'pending',delivery:'sent'});
  settings.set(key,record);
  return record;
}
