import {stages} from '../scenarios/ssh.ts';
import { exampleReview, workerPublicKey, verifiedRegistrySample } from './railway-review.ts';
import { createHash } from 'node:crypto';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { changeFor } from './lifecycle.ts';
import { denied,empty,missing,ok,problem } from './response.ts';

const time='2026-12-26T15:24:00Z';
const expiresAt='2099-01-01T00:00:00Z';
const digest='sha256:'+'5'.repeat(64);
const conflict=problem(409,'Review the current connection before continuing.');
export function launchAuthorization(w:World) {
  if (!['launch-connect','launch-grant'].includes(w.scenario) || w.installation.role!=='hub' ||
      w.session.installationId!==w.installation.id || !w.session.subjectId ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.slug===t.id && t.role==='owner') ||
      w.spokes.some(s=>s.id==='studio-sandbox')) return;
  const row=w.access.byTeam.get('fractalsynapse')?.find(r=>r.id==='railway');
  if (row?.teamId!=='fractalsynapse' || row.integrationId!=='railway' || row.status!=='expired' ||
      !row.evidence || row.allowedResources?.join()!=='internal-platfolio') return;
  const subject=JSON.stringify([w.installation.id,w.session.subjectId,w.scenario]);
  const pending=()=>w.access.launchConsent===subject;
  return {
    begin() {
      if (w.access.launchConsent!==undefined) return false;
      w.access.launchConsent=subject;
      return true;
    },
    pending,
    finish(allow:boolean) {
      if (!pending() || !launchAuthorization(w)?.pending()) return;
      w.access.launchConsent=undefined;
      if (allow) {
        row.status='verified';
        row.evidence!.result='verified';
      }
      return '/dashboard/teams/fractalsynapse/spokes/new';
    }
  };
}

export function providerAccounts(scenario:string,teams:Model['Team'][],privateSite:boolean) {
  const mode=scenario.replace(/^access-/,'');
  const byTeam=new Map<string,Model['Connection'][]>();
  const registries=new Map<string,Model['Registry']>();
  const keys=new Map<string,Model['RegistryKey'][]>();
  for (const {id:teamId} of teams) {
    const access:Model['Connection'][]=[];
    const evidence:Model['Observation']={source:'provider',observedAt:time,freshness:'current',result:'verified',reference:'Studio'};
    function connection(id:string,label:string,status:Model['Connection']['status'],resources:string[]):Model['Connection'] {
      const row:Model['Connection']={id,integrationId:id,label,status,teamId,allowedResources:resources,
        evidence:{...evidence,result:status==='verified'?'verified':status==='pending'?'pending':'failed'},
        usedBy:[{installationId:privateSite?'studio':'hub',teamId,...(privateSite?{appId:teamId+'-workbench',environment:'staging'}:{spokeId:'studio-sandbox'})}]};
      access.push(row);
      return row;
    }
    if (mode.startsWith('store-')) connection('cloudflare','Cloudflare','verified',['studio.example']);
    connection('github','GitHub',mode.startsWith('github')?'expired':'verified',['platfolio-fixtures/workbench']);
    const pending=['enable','consent','new','token','confirm'].includes(mode);
    const railway=connection('railway','Railway',scenario==='review-remove-studio-sandbox-reauthorize'?'expired':pending?'pending':mode==='wrong'?'failed':'verified',pending?[]:['Internal Platfolio']);
    railway.railwayAccess=privateSite?pending?{method:'oauth'}:{method:'workspace_token',workspaceName:'Internal Platfolio'}:{method:'oauth'};
    connection('marketplace','Marketplace',mode==='later'?'pending':mode==='offline'?'revoked':'verified',['Fractal Synapse']);
    connection('server','Server',mode==='key-verified'?'verified':'pending',['studio-node-01']);
    byTeam.set(teamId,access);
    const registry:Model['Registry']={mode:'included',status:'verified',origin:'https://registry.studio.example',dnsName:'registry.studio.example',
      evidence:[{...evidence,reference:'Registry storage endpoint'}]};
    if (mode==='upstream') {
      registry.mode='existing';
      registry.upstream={origin:'https://registry.example',repository:'workbench/web',digest,verifiedAt:time};
    }
    registries.set(teamId,registry);
    keys.set(teamId,mode==='registry'?[]:[{id:'build-key',repository:'workbench/web',access:'pull',expiresAt,
      ...(mode==='revoked'&&{revokedAt:time})}]);
  }
  const enrollment=new Map<string,string>();
  if (scenario.startsWith('access-') && Object.hasOwn(stages,mode))
    enrollment.set(privateSite?'product-engineering':'fractalsynapse',mode);
  return {ownerReport:undefined as 'pending'|'railway'|'runner'|undefined,launchConsent:undefined as undefined|string,byTeam,registries,keys,mode,enrollment,replacementDraft:'initial' as 'initial'|'rejected'|'cancelled',reviews:new Map<string,{teamId:string;review:Model['RailwayWorkspaceTokenReview']}>(),
    pending:undefined as undefined|{digest:string;connection:Model['Connection']}};
}
export function settleConnection(w:World) {
  const pending=w.access.pending;
  if (pending && w.change?.plan.digest===pending.digest && w.change.operation?.state==='succeeded') {
    pending.connection.status='revoked';
    pending.connection.allowedResources=[];
    w.access.pending=undefined;
  }
}
export function connectionOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>,query?:URLSearchParams,request?:Request) {
  if (op==='getVault' && !w.owner && w.installation.role==='spoke') return ok({state:'ready',autoUnseal:true,workerPublicKey:workerPublicKey(w)});
  const teamId=path.teamId;
  if (!teamId) return;
  const {byTeam,keys,registries,mode,reviews}=w.access;
  const rows=byTeam.get(teamId);
  const registry=registries.get(teamId);
  const teamKeys=keys.get(teamId);
  if (!rows || !registry || !teamKeys) return;
  const owner=w.teams.some(t=>t.id===teamId && t.role==='owner');
  const connection=rows.find(r=>r.id===(path.connectionId??body.integrationId??body.connectionId));
  const railway=rows.find(r=>r.id==='railway')!;
  switch(op) {
    case 'getConnection': {
      if (!owner) return denied;
      const current=w.access.enrollment.get(teamId);
      const step=current ? stages[current] : undefined;
      if (!step || connection?.id!=='server') return ok(connection);
      const [instruction,detail,observation,next,action]=step;
      return ok({...connection,enrollment:{step:current,instruction,detail,observation,next,action,expired:current==='expired'}});
    }
    case 'listConnections':return owner?ok({items:query?.has("integrationId")?rows.filter(row=>row.integrationId===query.get("integrationId")):rows}):denied;
    case 'beginConnection':case 'reauthorizeConnection':
      if (!owner || !connection) return denied;
      if (op==='reauthorizeConnection' && body.continuation?.startsWith('enrollment-')) {
        const current=w.access.enrollment.get(teamId);
        const next=current && stages[current]?.[3];
        const team=w.teams.find(t=>t.id===teamId);
        if (!team || connection.id!=='server' || !next || !Object.hasOwn(stages,next) ||
            body.continuation!=='enrollment-'+current || !request?.headers.has('Idempotency-Key')) return conflict;
        w.access.enrollment.set(teamId,next);
        if (next==='key-verified') {
          connection.status='verified';
          if (connection.evidence) connection.evidence.result='verified';
        }
        return ok({id:connection.id,href:w.installation.origin+'/dashboard/teams/'+encodeURIComponent(team.slug)+
          '/connections/server?step='+next,expiresAt});
      }
      if (body.continuation==='new-spoke' && ['launch-connect','launch-grant'].includes(w.scenario) &&
          (op!=='beginConnection' || teamId!=='fractalsynapse' || connection!==railway || body.label!=='Railway' ||
           !request?.headers.get('Idempotency-Key') || !launchAuthorization(w)?.begin())) return conflict;
      return ok({id:connection.id,href:'https://provider.example/authorize/'+teamId+'/'+connection.id,expiresAt});
    case 'planConnectionChange':case 'planMarketplaceDisconnection': {
      if (!owner) return denied;
      const item=op==='planMarketplaceDisconnection'?rows.find(r=>r.id==='marketplace'):connection;
      if (!item) return missing;
      const change=changeFor('review-disconnect-'+item.id+'-studio',w.installation,time);
      if (!change) return missing;
      change.plan.scope={installationId:w.installation.id,teamId};
      change.summary='Disconnect '+item.label+' from '+teamId;
      change.plan.changes=[change.summary,'Keep running workloads and their current release pins.'];
      change.plan.digest='sha256:'+createHash('sha256').update(JSON.stringify([change.plan.changes,w.revision])).digest('hex');
      w.change=change;
      w.access.pending={connection:item,digest:change.plan.digest};
      return ok(change.plan,201);
    }
    case 'prepareRailwayWorkspaceTokenReview': {
      if (!owner || w.installation.role!=='spoke') return denied;
      if (!exampleReview(w,teamId,request?.headers.get('Idempotency-Key') ?? '',body.action!,body.encryptedHandoff!)) return problem(400,'Use the offline workspace example.');
      if (mode==='mismatch') {
        w.access.replacementDraft='rejected';
        return problem(409,'This token belongs to a different Railway workspace.');
      }
      const id='token-review-'+w.revision;
      const review:Model['RailwayWorkspaceTokenReview']={id,digest,expiresAt,workspaceName:'Internal Platfolio',action:body.action==='replace'?'replace':'connect'};
      reviews.set(id,{teamId,review});
      return ok(review,201);
    }
    case 'decideRailwayWorkspaceTokenReview': {
      const saved=reviews.get(path.reviewId!);
      if (!owner || saved?.teamId!==teamId) return denied;
      if (body.digest!==saved.review.digest) return conflict;
      reviews.delete(saved.review.id);
      if (body.decision==='cancel') return empty;
      railway.status='verified';
      railway.railwayAccess={method:'workspace_token',workspaceName:saved.review.workspaceName};
      railway.allowedResources=[saved.review.workspaceName];
      if (railway.evidence) railway.evidence.result='verified';
      return ok(railway);
    }
    case 'getRegistry':return ok(registry);
    case 'listRegistryKeys':return owner?ok({items:teamKeys}):denied;
    case 'revokeRegistryKey': {
      if (!owner) return denied;
      const key=teamKeys.find(k=>k.id===path.registryKeyId);
      if (!key || key.revokedAt) return missing;
      key.revokedAt=time;
      return empty;
    }
    case 'issueRegistryKey': {
      if (!owner) return denied;
      const key:Model['RegistryKey']={id:'workspace-key-'+w.revision,repository:body.repository!,access:body.access==='pull'?'pull':'push_pull',expiresAt:body.expiresAt!};
      teamKeys.unshift(key);
      return ok({key,username:key.id,token:'example-only-'+key.id});
    }
    case 'provisionIncludedRegistry':case 'attachExistingRegistry': {
      if (!owner) return denied;
      const attach=op==='attachExistingRegistry';
      if (attach && (teamId!=='product-engineering' || w.installation.id!=='studio' || !verifiedRegistrySample(w,body))) return conflict;
      if (attach) {
        registry.mode='existing';
        registry.upstream={origin:body.origin!,repository:body.repository!,digest:body.digest!,verifiedAt:time};
      } else {registry.mode='included';delete registry.upstream;}
      const id='registry-'+w.revision;
      const job:Model['Operation']={id,scope:{teamId,installationId:w.installation.id},action:attach?'attach_registry':'provision_registry',
        state:'succeeded',createdAt:time,evidence:registry.evidence!,blockers:[],link:{rel:'operation',href:w.installation.origin+'/dashboard/operations/'+id}};
      w.deployments.operations.set(id,job);
      return ok(job,202);
    }
  }
}

// Provider evidence arrives after the owner has opened Connections.
// Preserve resource scope and consumers. Only the observed grant changes.
export function loseGrant(w:World,event:string) {
  const team='product-engineering';
  const build=event==='build';
  const github=event==='github' || build;
  if (build) {
    const deployment=w.deployments.entries.find(d=>d.id==='example-build');
    const env=w.deployments.environments.get(team+'-workbench')?.find(e=>e.name==='staging');
    if (deployment?.scope.appId!==team+'-workbench' || deployment.scope.environment!=='staging' ||
        deployment.scope.teamId!==team || deployment.scope.installationId!=='studio' ||
        deployment.state!=='failed' || deployment.summary?.change!=='build_source' ||
        deployment.summary.blocker!=='GitHub access expired. Applied 0.3.9 remains active.' ||
        deployment.applied?.releaseId!=='0.3.9' || deployment.desired?.releaseId!=='0.4.0' ||
        deployment.applied.digest!==env?.applied?.digest ||
        !deployment.evidence.some(e=>e.source==='ci' && e.result==='failed')) return false;
  }
  const provider=github?'github':'marketplace';
  const row=w.access.byTeam.get(team)?.find(c=>c.id===provider);
  if ((!github && event!=='offline') || w.scenario!==(build?'spoke':'access-spoke') || w.writes.size ||
      w.installation.role!=='spoke' || w.installation.id!=='studio' || w.session.installationId!=='studio' ||
      w.session.subjectId!=='adrian' || !w.teams.some(t=>t.id===team && t.role==='owner') ||
      row?.teamId!==team || row.integrationId!==provider || row.status!=='verified' ||
      row.evidence?.result!=='verified' || row.evidence.source!=='provider' ||
      row.allowedResources?.length!==1 || row.allowedResources[0] !== (github?'platfolio-fixtures/workbench':'Fractal Synapse') ||
      !row.usedBy?.some(r=>r.installationId==='studio' && r.teamId===team && r.appId===team+'-workbench' && r.environment==='staging')) return false;
  row.evidence.result='failed';
  row.status=github?'expired':'revoked';
  return true;
}
