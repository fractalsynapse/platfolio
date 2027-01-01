import {workerPublicKey,validRecovery,recoveryFile} from './railway-review.ts';
import {installationCheck} from '../scenarios/inspection.ts';
import type { Scenario } from '../scenarios/index.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { denied, missing, ok, problem } from './response.ts';

export const setupScenarios = {
  'setup-mail': {world:'spoke'}, 'setup-vault': {world:'spoke'}, 'setup-recovery': {world:'spoke'},
  'setup-services': {world:'spoke'}, 'setup-retry': {world:'spoke'}, 'setup-connected': {world:'spoke'},
  'setup-ready': {world:'spoke'},
} as const;

export function ownerSetup(scenario:Scenario, installation:Model['Installation']) {
  if (!Object.hasOwn(setupScenarios,scenario) && !scenario.startsWith('admin-') &&
      !['review-disable-studio-hub-sign-in','review-enable-studio-hub-sign-in','job-reconcile-studio-hub-sign-in-disabled',
        'job-reconcile-studio-hub-sign-in-registering'].includes(scenario)) return;
  const currentStep = scenario==='setup-mail' ? 'verify_mail' :
    scenario==='setup-vault' || scenario==='setup-recovery' ? 'prepare_vault' :
    scenario==='setup-services' || scenario==='setup-retry' ? 'connect_services' : 'ready';
  const setup: Model['Setup'] = {required:currentStep!=='ready',currentStep,
    mail:currentStep==='verify_mail'?'unconfigured':'ready',
    vault:scenario==='setup-recovery'?'sealed':currentStep==='prepare_vault'||currentStep==='verify_mail'?'uninitialized':'ready',
    registry:'ready',marketplace:scenario==='setup-connected'?'connected':scenario==='setup-retry'?'failed':'unconnected'};
  const relay:Model['MailStatus'] = {state:setup.mail,host:'smtp.studio.example',port:465,transport:'tls',
    username:'notifications',from:'notifications@studio.example'};
  if (scenario==='admin-relay-down') relay.state='failed';
  if (scenario==='admin-relay-saved') relay.host='relay.studio.example';
  const jobs = new Map<string,Model['Operation']>();
  function finish(action:string) {
    const id = action.replaceAll('_','-')+'-'+(jobs.size+1);
    const createdAt='2026-12-26T15:24:00Z';
    const job:Model['Operation']={id,scope:{installationId:installation.id},state:'succeeded',action,createdAt,
      evidence:[{source:'provider',observedAt:createdAt,freshness:'current',result:'verified'}],
      blockers:[],link:{rel:'operation',href:installation.origin+'/dashboard/operations/'+id}};
    jobs.set(id,job);
    return job;
  }
  return {setup,relay,jobs,finish,enrollmentOutage:false};
}

export function failNextEnrollment(w:World) {
  const owner=w.owner;
  if (w.scenario!=='setup-services' || !owner || owner.enrollmentOutage || owner.jobs.size ||
      owner.setup.currentStep!=='connect_services' || owner.setup.marketplace!=='unconnected' ||
      owner.setup.vault!=='ready' || owner.setup.mail!=='ready' || owner.setup.registry!=='ready') return false;
  owner.enrollmentOutage=true;
  return true;
}

export function setupOperation(w:World, operation:string, path:Record<string,string>, body:Record<string,string>) {
  const owner=w.owner;
  if (!owner) return operation==='getMail' ? denied : undefined;
  const {setup,relay,finish}=owner;
  const recoveryId = 'studio-recovery';
  const invalid = problem(409,'Return to setup and check the current step.');
  switch (operation) {
    case 'getSetup': {
      // Construct response links without mutating the observed setup record.
      const current={...setup};
      if (setup.currentStep==='connect_services' || setup.currentStep==='ready') {
        current.next={rel:'marketplace-connection',href:w.installation.origin+'/api/v2/teams/product-engineering/marketplace-connection'};
      }
      if (w.scenario.startsWith('admin-')) {
        const step=w.admin.observation ?? w.scenario.slice('admin-'.length);
        const check=installationCheck(w,step);
        if (check) return ok({...current,inspection:{
          step,subject:check.title,status:check.status,detail:check.detail,blocked:check.blocked,
          facts:check.items.map(([name,value])=>({name,value})),recommendation:check.action,
          ...(check.confirmation && {confirmation:check.confirmation}),
        }});
      }
      return ok(current);
    }
    case 'getMail': return ok(relay);
    case 'verifyMail':
      if (setup.currentStep!=='verify_mail' && !w.scenario.startsWith('admin-')) return invalid;
      Object.assign(relay,{host:body.host,username:body.username,from:body.from,port:body.port,transport:body.transport,state:'ready'});
      setup.mail='ready';
      if (!w.scenario.startsWith('admin-')) setup.currentStep='prepare_vault';
      return ok(finish('verify_mail'),202);
    case 'getVault':
      return ok({state:setup.vault,autoUnseal:setup.vault!=='sealed',workerPublicKey:workerPublicKey(w),
        ...(setup.vault==='sealed' && {recovery:{rel:'recovery',href:w.installation.origin+'/api/v2/setup/vault/recovery/'+recoveryId}})});
    case 'runVaultRecovery':
      if (!validRecovery(w,body.action!,body.encryptedHandoff!) || setup.currentStep!=='prepare_vault') return invalid;
      if (body.action==='initialize' && setup.vault==='uninitialized') {
        setup.vault='sealed';
        return ok(finish('initialize_vault'),202);
      }
      if (body.action!=='unlock' || setup.vault!=='sealed') return invalid;
      setup.vault='ready';
      setup.currentStep='connect_services';
      return ok(finish('unlock_vault'),202);
    case 'downloadVaultRecovery':
      return path.operationId===recoveryId && setup.vault==='sealed' ? ok({encryptedRecovery:recoveryFile(w)}) : missing;
    case 'getRegistry': return ok({mode:'included',status:'verified'});
    case 'getMarketplaceConnection':
      return ok({state:setup.marketplace,hubTeamId:'fractalsynapse'});
    case 'setSetupChoice':
      if (setup.vault!=='ready') return invalid;
      if (!body.marketplace) {
        setup.currentStep='ready';
        setup.required=false;
      }
      return ok(setup);
    case 'enrollMarketplace':
      if (setup.vault!=='ready' || path.teamId!=='product-engineering' || body.hubTeamId!=='fractalsynapse') return invalid;
      if (owner.enrollmentOutage) {
        owner.enrollmentOutage=false;
        setup.marketplace='failed';
        const job=finish('enroll_marketplace');
        job.state='failed';
        job.evidence[0]!.result='failed';
        return ok(job,202);
      }
      setup.marketplace='connected';
      setup.currentStep='ready';
      setup.required=false;
      return ok(finish('enroll_marketplace'),202);
  }
}
