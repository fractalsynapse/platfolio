import type { Model } from '../../nav/src/server/contracts.ts';
import type { Scenario } from '../scenarios/index.ts';
import type { changeFor } from '../operations/lifecycle.ts';

type Change = ReturnType<typeof changeFor>;
type Deployment = Model['Deployment'];
const digest = (digit:string) => 'sha256:' + digit.repeat(64);
const release = (releaseId:string,digit:string):Model['Pin'] =>
  ({kind:'release',releaseId,digest:digest(digit),recipeDigest:digest('f')});
export const workbenchPin = () => release('0.3.9','9');
const source = (sourceCommit:string,digit:string):Model['Pin'] =>
  ({kind:'source',sourceCommit,sourceTag:sourceCommit,digest:digest(digit),composeDigest:digest('f'),
    images:[{service:'web',repository:'studio.example/web',digest:digest(digit)}]});

function observeHealth(environment:Model['Environment'],event:'health-overdue'|'endpoint-down') {
  const probe=environment.evidence.find(item=>item.source==='application');
  if (!probe || !environment.applied || environment.state!=='healthy') return false;
  if (event==='health-overdue') {
    environment.state='unknown';
    environment.evidence=environment.evidence.map(item=>item.reference?item:
      {...item,freshness:'stale',observedAt:'2026-12-26T14:24:00Z'});
  } else {
    environment.state='degraded';
    probe.result='failed';
  }
  return true;
}

// A check arrives after the operator loaded the overview. Only the
// production observation changes, never the applied pin or deployment log.
export function workbenchHealth(world:import('./world.ts').World,event:'health-overdue'|'endpoint-down') {
  if (world.scenario!=='spoke' || world.installation.role!=='spoke') return false;
  const production=world.deployments.environments.get('product-engineering-workbench')?.find(e=>e.name==='production');
  return !!production && observeHealth(production,event);
}

// Source builds stop at the step selected for review. A failed or retried build never replaces the running image.
export function journal(installation:Model['Installation'],apps:Model['App'][],time:string,scenario:Scenario,purchase?:Model['Receipt']) {
  const entries:Deployment[] = [];
  const environments = new Map<string,Model['Environment'][]>();
  const operations = new Map<string,Model['Operation']>();
  const steps:Scenario[] = ['source-built','source-running','upload-failed','upload-retried','source-applied'];
  const step = steps.indexOf(scenario);
  const studio = installation.role==='spoke';
  for (const app of apps) {
    const records = app.environments.map((name):Model['Environment'] => {
      const scope = {installationId:installation.id,teamId:app.teamId,appId:app.id,environment:name};
      const environment:Model['Environment'] = {name,state:'healthy',evidence:[]};
      const add = (id:string, desired:Model['Pin'], minutes:number, change:Model['DeploymentHistorySummary']['change']='deploy',blocker?:string) => {
        const updatedAt = new Date(Date.parse(time)-minutes*60000).toISOString();
        const build = change==='build_source';
        const evidence:Model['Observation'][] = [{source:build?'ci':'provider',observedAt:updatedAt,freshness:'current',
          result:blocker?'failed':'verified',reference:id}];
        const upload = build && desired.kind==='source';
        if (upload) {
          evidence[0]!.result = 'verified';
          evidence.push({source:'registry',observedAt:updatedAt,freshness:'current',
            result:blocker?'failed':'verified',reference:blocker ?? 'Verified web image '+desired.digest});
        } else if (!build) {
          evidence.push({source:'provider',observedAt:updatedAt,freshness:'current',result:'verified',reference:'web · '+desired.digest},
            {source:'application',observedAt:updatedAt,freshness:'current',result:'verified',reference:'HTTPS readiness passed'});
        }
        const row:Deployment = {id,scope,state:blocker?'failed':'succeeded',desired,evidence,
          summary:{change,updatedAt,actorName:'Adrian Webb',...(blocker && {blocker}),...(build && {origin:'github_actions'})}};
        if (blocker) {
          if (environment.applied) row.applied = environment.applied;
          if (upload) {
            const {images:unused, ...requested} = desired;
            row.desired = requested;
          }
          row.operationId = id;
          operations.set(id,{id,scope,state:'failed',action:change,createdAt:updatedAt,evidence,
            blockers:[{code:upload?'artifact_verification_failed':'provider_authorization_required',message:blocker}],
            link:{rel:'operation',href:installation.origin+'/dashboard/operations/'+id}});
        } else if (!build) {
          environment.applied = row.applied = desired;
          environment.evidence = [evidence[0]!,{source:'provider',observedAt:time,freshness:'current',result:'verified'},
            {source:'application',observedAt:time,freshness:'current',result:'verified'}];
          environment.webUrl = 'https://'+app.slug+'-'+name+'.studio.example';
        }
        environment.desired = row.desired ?? desired;
        entries.push(row);
      };
      if (studio && app.teamId==='product-engineering') {
        const staging = name==='staging';
        if (app.slug==='workbench') {
          if (staging) add('3cf7bfe5-30ad-465e-9425-012b8046cb54',release('0.3.8','8'),5200);
          add(staging?'87f6a3fc-e332-4dd4-a094-128482dcf067':'b1426c03-8a01-4fda-8341-42c6e80a3427',workbenchPin(),staging?2400:3100);
          if (staging) add('example-build',release('0.4.0','4'),56,'build_source','GitHub access expired. Applied 0.3.9 remains active.');
          else {
            add('88e2cb2b-39ba-49bc-8ea1-91b7f11e3fef',release('0.4.0','4'),117,'promote_release');
            if (scenario==='health-overdue' || scenario==='endpoint-down') observeHealth(environment,scenario);
          }
        } else if (app.slug==='field-notes') {
          if (!staging && (scenario==='outage' || scenario.startsWith('rollback'))) {
            add('field-notes-021-production',release('0.2.1','b'),180);
          }
          if (scenario==='app-purchase') {
            if (purchase?.teamId!==app.teamId || purchase.id!=='field-021' || purchase.orderId!=='PF-1048' ||
                purchase.platformTitle!=='Field Notes' || purchase.releaseId!=='0.2.1' || purchase.version!==purchase.releaseId ||
                purchase.pin.kind!=='release' || purchase.pin.releaseId!==purchase.releaseId || !purchase.pin.recipeDigest ||
                !purchase.pin.images?.some(image=>image.service==='web' && image.digest && image.repository==='registry.example/field-021'))
              throw Error('Missing PF-1048 Field Notes release pin');
            if (staging) add('field-notes-staging',structuredClone(purchase.pin),56);
          } else if (scenario==='field-source' || ['app-deployed','app-publication'].includes(scenario)) {
            if (staging) add('field-notes-staging',source('381f7ac','d'),56);
          } else {
            add('field-notes-022-'+name,{...release('0.2.2','c'),recipeDigest:digest('e')},staging?120:37,
              staging?'deploy':'promote_release');
            if (scenario==='outage' && !staging) {
              environment.state='degraded';
              environment.evidence.find(e=>e.source==='application')!.result='failed';
            }
          }
        } else if (app.slug==='studio-web') {
          if (step>=0) add('build-88db17a',source('88db17a','b'),2900,'build_source');
          if (step>=1) add('ee34d84a-5a6e-45aa-bf16-a14e5f587727',source('88db17a','b'),2890);
          if (step>=2) add('build-9c1f4c2',source('9c1f4c2','a'),1800,'build_source','Upload to the private registry timed out. The previous deployment is still running.');
          if (step>=3) add('retry-9c1f4c2',source('9c1f4c2','a'),1700,'build_source');
          if (step===-1 || step>=4) add('786bb67b-d5fd-4cce-ab06-129924ff26dd',source('9c1f4c2','a'),39);
        } else if (app.slug==='api-gateway') add('79e8baf9-894c-407f-afd5-b78389b470d3',release('1.4.2','1'),69);
        else if (app.slug==='starter-web' && scenario==='domains-starter') add('starter-web-production',source('381f7ac','d'),180);
        else if (app.slug==='studio-workbench') {
          add('bf778a64-e230-4b3e-bca7-38f56d145642',release('0.4.0','4'),1440);
          if (scenario==='triage-returned' || scenario==='triage-revised')
            add('20863216-fd17-4b1d-86a9-7d27a9d0621e',release('0.4.1','5'),15);
        }
      }
      return environment;
    });
    environments.set(app.id,records);
  }
  entries.sort((a,b)=>b.summary!.updatedAt.localeCompare(a.summary!.updatedAt));
  return {entries, environments, operations};
}

// Project live approvals and polls into the same list and detail responses, without snapshotting the job.
export function history(entries:Deployment[],change:Change,teamId:string) {
  const rows = entries.filter(row=>row.scope.teamId===teamId);
  if (change?.plan.scope.teamId===teamId) {
    const {plan,operation,environment,approval,time} = change;
    const desired=plan.proposed ?? (plan.action==='redeploy' ? plan.expected : undefined);
    const blocker = operation?.blockers[0]?.message ?? plan.blockers[0]?.message;
    rows.unshift({id:plan.id,scope:plan.scope,state:operation?.state ?? 'waiting',evidence:operation?.evidence ?? [],
      ...(desired && {desired}),...(environment.applied && {applied:environment.applied}),
      ...(operation ? {operationId:operation.id} : {review:{status:blocker?'blocked':approval?'approved':'awaiting_approval'}}),
      summary:{change:plan.action==='rollback_images'?'rollback_images':plan.action==='restore'?'restore':plan.action==='redeploy'?'redeploy':plan.action==='resume'?'resume':
        plan.action==='stop_keep_data'?'stop_keep_data':'promote_release',updatedAt:time,
        actorName:plan.action==='redeploy' && !(change.decision && 'record' in change.decision)?'Deployment assistant':'Adrian Webb',...(blocker && {blocker})}});
  }
  return rows;
}
