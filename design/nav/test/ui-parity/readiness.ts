import {referenceOverlay} from '../../../viewer/server/promotion.ts';
import {sandboxMail,sandboxNotice,sandboxViews} from '../../../fixtures/runtime/sandbox-mail.ts';
import {harborMail,harborNotice,harborViews} from '../../../fixtures/runtime/harbor-mail.ts';
import {releaseMail,releaseNotice,releaseViews} from '../../../fixtures/runtime/release-mail.ts';
import {acquisitionMail,acquisitionNotice,acquisitionViews} from '../../../fixtures/runtime/acquisition-mail.ts';
import {launchNotice,launchMail} from '../../../fixtures/runtime/launch-mail.ts';
import {fleetNotice,fleetMail} from '../../../fixtures/runtime/fleet-mail.ts';
import {buyerNotice} from '../../../fixtures/runtime/buyer-mail.ts';
import {eligibilityNotice} from '../../../fixtures/runtime/eligibility-mail.ts';
import {sellerHistoryNotice,ledger,onboardingViews} from '../../../fixtures/runtime/seller-history.ts';
import {createHash} from 'node:crypto';
import {billingNotice,statement} from '../../../fixtures/runtime/billing-mail.ts';
import {supportNotice} from '../../../fixtures/runtime/support-mail.ts';
import {domainNotice,domainContext} from '../../../fixtures/runtime/domain-mail.ts';
import {reviewerNotice} from '../../../fixtures/runtime/reviewer-mail.ts';
import {connectionNotice,expiredLaunchViews,overviewViews} from '../../../fixtures/runtime/connection-mail.ts';
import {packageNotice,packageContext} from '../../../fixtures/runtime/integration-mail.ts';
import {blockedPlacement} from '../../../viewer/catalog/index.ts';
import {supportVisits,workerEvents} from '../../../fixtures/operations/triage.ts';
import {merger,publicNotice,recognition,proposalNotice,ownerLink,ballotMail} from '../../../fixtures/runtime/ballot-mail.ts';
import {outcomes,allocation} from '../../../fixtures/operations/report-settlement.ts';
import {studioMail} from '../../../fixtures/runtime/studio-mail.ts';
import {repository,requested,serving} from '../../../fixtures/operations/workbench-build.ts';
import {buildScreens,buildFailures,integrationTabs,teamMarketplace,cloudflareReviews,integrationPlan,fieldSourceViews,blockedBuild,expiredGithubViews,domainVisits,editionLinks,uploadTargets} from '../../../viewer/catalog/index.ts';
import {hubPath} from '../../../fixtures/runtime/publisher-mail.ts';
import {expectedStatement,sellerEvents,sellerViews,sellerScope} from '../../../fixtures/operations/seller-notice.ts';
import {sourceNotices} from '../../../fixtures/operations/source-notice.ts';
import {settingDetails,studioDraftViews,studioImageViews} from '../../../fixtures/operations/configuration-notice.ts';
import {observationDetails} from '../../../fixtures/operations/owner-observation.ts';
import {dependencyVisits,dependencyMatches} from '../../../fixtures/runtime/dependency-events.ts';
import {buyerSource} from '../../../fixtures/operations/editions.ts';
import {notices} from '../../../fixtures/operations/agent-notices.ts';
import {launchMoves} from '../../../viewer/catalog/launch-migrations.ts';
import {providerHistory,dnsStates} from './dns-choice.ts';
import {choices} from '../../../viewer/catalog/dns.ts';
import {starterArrival,starterTrace} from './starter-hosting.ts';
import {packageHistory} from '../../../viewer/catalog/npm.ts';
import {enrollmentHistory} from './workbench.ts';
import {enrollmentStep,operator} from '../../../viewer/catalog/enrollment.ts';
import { dockConditions, creditDrafts, dockEntries, dockSteps } from '../../../viewer/catalog/dock.ts';
import { activeAdministration, mailReturns, latestPoint } from './administration.ts';
import {releasePaths} from './hub-release.ts';
import { domainMatches,domainTrace } from './domain.ts';
import {publicationMatches} from './listing.ts';
import {teamEvents} from '../../../fixtures/operations/team-events.ts';
import {sandboxMatches,sandboxVisits,disclosureMatches} from './sandbox.ts';
import {retainedReceipt} from './workspace-plan.ts';
import {launchHistoryPair,workspacePair,workspaceWrites} from './workspace-plan.ts';
import {publicBodies} from './public-body.ts';
import { componentCell, compareComponents, type ComponentMatrix } from './components.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { catalog } from '../../../viewer/catalog/index.ts';
import { classify } from './policy.ts';
import type { Audit } from './audit.ts';
import type { Action, transition } from './transitions.ts';
import type { Quality } from './quality.ts';
import type { Variant } from './evidence.ts';

type Signature = { pixels: string; semantics: string };
type Baseline = Record<string, Signature>;
type Edge = { contracts?:{web:string[];design:string[]}; action: Action; errors: string[]; result?: Awaited<ReturnType<typeof transition>> };
type Cell = Variant & { audit: Signature & { web: Quality; design: Quality } };
type Capture = { results: Cell[]; contracts: { web: string[]; design: string[] } };
const reference = 'design/ui-approved.json';

export function regression(before: Baseline, after: Baseline) {
  const differences: Record<string, string[]> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const prior = before[key],
      next = after[key];
    const fields = !prior
      ? ['new']
      : !next
        ? ['removed']
        : ['pixels', 'semantics'].filter(
            (field) => prior[field as keyof Signature] !== next[field as keyof Signature],
          );
    if (fields.length) differences[key] = fields;
  }
  return differences;
}

export function removalReads(trace:string[]) {
  // Each operation document fetches its plan and workspace concurrently.
  // Preserve every request and poll boundary, including the initial read.
  const job='GET getOperation 202  ', plan='GET getPlan 200  ', spoke='GET getSpoke 200  ';
  const reads=trace.filter(v=>!v.startsWith('GET ') || /^GET (getOperation|getPlan|getSpoke) /.test(v));
  for (const start of [1,5,9]) {
    if (reads[start]===spoke && reads[start+1]===plan) reads.splice(start,2,plan,spoke);
  }
  return isDeepStrictEqual(reads,[job,plan,spoke,job,job,plan,spoke,job,job,plan,spoke]);
}

export function accepted(edge: Edge) {
  if (edge.action.grantAccess) {
    const step=edge.action.grantAccess;
    const result=edge.result;
    if (!result?.passed || !edge.contracts || !result.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    const path='/dashboard/teams/product-engineering/settings?agent='+
      ({prepare:'issue&grant=gr-061',audit:'access',issue:'issue'} as const)[step];
    const reads=['GET listAgentGrants 200  ','GET listAgentApiKeys 200  '];
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const ops=edge.contracts[lane].filter(line=>!line.startsWith('GET ') || line.includes('Agent'));
      if (!('grantVisit' in side) || side.grantVisit!==step || side.path!==path ||
          !isDeepStrictEqual(side.methods,step==='audit'?[]:[step==='prepare'?'GET':'POST']) ||
          !isDeepStrictEqual(side.requests,step==='audit'?[]:[200]) ||
          !isDeepStrictEqual(ops,step==='audit'?reads:step==='prepare'?[...reads,...reads]:
            [...reads,reads[0],'POST issueAgentApiKey 201 audience,expiresAt,label ',reads[1]])) return false;
    }
  }
  if (edge.action.assessRisk) {
    const result=edge.result;
    if (!result?.passed || !edge.contracts || !result.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const history=edge.contracts[lane].filter(line=>!line.startsWith('GET ') || line.startsWith('GET getReview '));
      if (!('technicalDecision' in side) || side.technicalDecision!=='under_review' ||
          !isDeepStrictEqual(side.methods,['POST','GET']) || !isDeepStrictEqual(side.requests,[303,200]) ||
          !isDeepStrictEqual(history,['GET getReview 200  ','PUT setTechnicalReview 200 cost,decision,feasibility,rationale,risk ','GET getReview 200  '])) return false;
    }
  }
  if (edge.action.ballotStep==='conflict') {
    const result=edge.result;
    if (!result?.passed || !edge.contracts || !result.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const lane of ['web','design'] as const) {
      const read='GET getTeamBallot 200  ';
      const history=edge.contracts[lane].filter(line=>!line.startsWith('GET ') || line.startsWith('GET getTeamBallot '));
      if (!isDeepStrictEqual(history,[read,read,read,'PUT setTeamBallot 200 allocations,periodId,shortlistChanges ',read,read])) return false;
    }
  }
  if (edge.action.shortlistFilter) {
    const term=edge.action.shortlistFilter;
    const result=edge.result;
    const delivered=term==='delivered';
    const path='/dashboard/teams/harbor-studio/projects/platfolio/priorities?'+(delivered?'state=delivered':'q='+term);
    if (!result?.passed || !edge.contracts || !result.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const lane of ['web','design'] as const) {
      const proof=result[lane];
      const reads=edge.contracts[lane].filter(line=>!line.startsWith('GET ') || line.startsWith('GET listTeamPriorityProposals '));
      const shortlist='GET listTeamPriorityProposals 200  limit,view';
      if (!('shortlistFilter' in proof) || proof.shortlistFilter!==term || proof.path!==path ||
          !isDeepStrictEqual(proof.methods,['GET']) || !isDeepStrictEqual(proof.requests,[200]) ||
          !isDeepStrictEqual(reads,['GET listTeamPriorityProposals 200  ',shortlist,
            'GET listTeamPriorityProposals 200  '+(delivered?'state':'q'),shortlist])) return false;
    }
  }
  if (edge.action.ownerReport) {
    const mode=edge.action.ownerReport;
    const pending=mode==='pending';
    const event=mode==='runner'?'sandbox-runner':'sandbox-railway';
    const source=teamEvents[event][0];
    const pair=['dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-complete-6209095f',
      'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-ready-addc4fe6'];
    const target=pending?'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-blocked-9e830b47':pair[mode==='runner'?1:0];
    const result=edge.result;
    if (!result?.passed || !edge.contracts || !result.destinationAudit || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[...sandboxVisits(event).slice(0,2),source,'owner:'+mode]) ||
        edge.action.destination!==target || !isDeepStrictEqual(result.destinationAudit.matches,pending?[target]:pair)) return false;
    const reads=['GET getSpoke 200  ','GET getSpokePackage 200  teamId'];
    for (const lane of ['web','design'] as const) {
      const proof=result[lane];
      const history=edge.contracts[lane].filter(line=>!line.startsWith('GET ') ||
        /^GET (getConnection|getSpoke|getSpokePackage|getSharedServerFleet|getServerRunner) /.test(line));
      if (!('ownerState' in proof) || proof.ownerState!==(pending?'withheld':'retired') ||
          proof.path!==catalog.screens[source]!.url || !isDeepStrictEqual(proof.methods,[pending?'POST':'GET']) ||
          !isDeepStrictEqual(proof.requests,[200]) ||
          !isDeepStrictEqual(history,[...reads,event==='sandbox-railway'?'GET getConnection 200  ':'GET getSharedServerFleet 200  ',
            ...reads,...(pending?['POST revealSpokeBootstrap 409  ']:[])])) return false;
    }
  }
  if (edge.action.discloseOwner) {
    const event=edge.action.discloseOwner;
    const result=edge.result;
    const source=teamEvents[event][0];
    if (!edge.contracts || !result?.passed || !result.destinationAudit || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[...sandboxVisits(event).slice(0,2),source]) ||
        !disclosureMatches(event,edge.action.destination,result.destinationAudit.matches)) return false;
    const reads=['GET getSpoke 200  ','GET getSpokePackage 200  teamId'];
    for (const lane of ['web','design'] as const) {
      const proof=result[lane];
      const history=edge.contracts[lane].filter(line=>!line.startsWith('GET ') ||
        /^GET (getConnection|getSpoke|getSpokePackage|getSharedServerFleet|getServerRunner) /.test(line));
      if (!('path' in proof) || proof.path!==catalog.screens[source]!.url || !('methods' in proof) ||
          !isDeepStrictEqual(proof.methods,['POST']) || !isDeepStrictEqual(proof.requests,[200]) ||
          !isDeepStrictEqual(history,[...reads,event==='sandbox-railway'?'GET getConnection 200  ':'GET getSharedServerFleet 200  ',
            ...reads,'POST revealSpokeBootstrap 200  '])) return false;
    }
  }
  if (edge.action.credentialReturn) {
    const result=edge.result;
    const id=edge.action.destination;
    if (!edge.contracts || !result || !('visited' in result) || !result.visited || !result.destinationAudit ||
        !sandboxMatches('sandbox-railway',id,result.destinationAudit.matches) ||
        !isDeepStrictEqual(result.visited.slice(0,-1),sandboxVisits('sandbox-railway').slice(0,2)) ||
        launchMoves.get(result.visited.at(-1)+'/'+edge.action.label)?.destination!==id) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const disclosure=catalog.screens[result.visited.at(-1)!]?.scenario==='launch-waiting'?409:200;
      const read=['GET getSpoke 200  ','GET getSpokePackage 200  teamId'];
      const history=trace.filter(line=>!line.startsWith('GET ') || /^GET (getSpoke|getSpokePackage|getConnection) /.test(line));
      if (!isDeepStrictEqual(history,[...read,...read,'POST revealSpokeBootstrap '+disclosure+'  ','GET getConnection 200  ',...read]) ||
          !isDeepStrictEqual(result[side].requests,[200]) || !('methods' in result[side]) ||
          !isDeepStrictEqual(result[side].methods,['GET'])) return false;
    }
  }
  if (edge.action.dnsChoice) {
    const mode=edge.action.dnsChoice;
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!edge.contracts || !result || !('visited' in result) || !result.visited || !proof || proof.beforeHashes?.length!==2 ||
        result.visited.length!==2 || catalog.screens[result.visited[0]!]?.scenario!=='domains-'+mode ||
        result.visited[1]!==providerHistory(mode) || !isDeepStrictEqual(proof.matches,dnsStates(choices[mode][3])) ||
        !proof.matches.includes(edge.action.destination)) return false;
    for (const side of ['web','design'] as const)
      if (!isDeepStrictEqual(result[side].requests,[303,200]) || !('methods' in result[side]) || !isDeepStrictEqual(result[side].methods,['POST','GET']) ||
          edge.contracts[side].some(line=>!line.startsWith('GET '))) return false;
  }
  if (edge.action.destination==='starter-web-production-add-domain' ||
      edge.action.destination==='fractal-first-integration-submit') {
    if (!edge.contracts || !isDeepStrictEqual(edge.result?.destinationAudit?.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const)
      if (edge.contracts[side].some(line=>!line.startsWith('GET ')) ||
          !isDeepStrictEqual(edge.result?.[side].requests,[200])) return false;
  }
  if (edge.action.via?.some(step=>step.region==='page')) {
    const expected=edge.action.via.map(step=>'screen' in step?step.screen:step.path);
    if (!edge.contracts || !edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,expected)) return false;
    const change=edge.action.label==='Choose a workspace';
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      const first=trace.indexOf('GET listSpokes 200  limit');
      const list=trace.lastIndexOf('GET listPlatformReleases 200  ');
      if (trace.some(line=>!line.startsWith('GET ')) || first<0 || list<=first ||
          trace.filter(line=>line==='GET getPlatformRelease 200  ').length!==2 ||
          (change && !(first<trace.indexOf('GET listPlatforms 200  ') &&
             trace.indexOf('GET listPlatforms 200  ')<list && list<trace.lastIndexOf('GET getPlatformRelease 200  ') &&
             trace.lastIndexOf('GET getPlatformRelease 200  ')<trace.lastIndexOf('GET listSpokes 200  limit'))))
        return false;
    }
  }
  if (edge.action.label==='Verify' && edge.action.observeThrough==='succeeded' &&
      edge.action.destination.startsWith('dashboard-teams-workspace-apps-starter-worker-')) {
    const path=catalog.screens[edge.action.destination]?.url;
    const writes=['POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest '];
    if (!path || !edge.result || !edge.contracts) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const result=edge.result[side];
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),writes) ||
          trace.indexOf('GET getPlan 200  ')<0 || trace.indexOf('GET getPlan 200  ')>trace.indexOf(writes[0]!) ||
          trace.slice(trace.indexOf(writes[1]!)+1).filter(line=>line==='GET getOperation 202  ').length!==7 ||
          !('path' in result) || result.path!==path || result.heading!==edge.action.expectedHeading ||
          !isDeepStrictEqual(result.requests,[303,200,200,200,200])) return false;
    }
  }
  if (edge.action.privateLogin) {
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,['dashboard-private-workspace-d07e59d2'])) return false;
    for (const side of ['web','design'] as const) {
      const response=result[side];
      const trace=edge.contracts[side];
      const reads=['GET listTeams 200  limit','GET listInvitations 200  ','GET listNotifications 200  limit',
        'GET listNotifications 200  limit,view','GET getInstallation 200  ','GET getProfile 200  ','GET getMail 403  '];
      if (side==='web') reads.push('GET getSession 200  ');
      if (!('privateLogin' in response) || response.privateLogin!==edge.action.privateLogin ||
          response.path!=='/dashboard' || !isDeepStrictEqual(response.requests,[200]) ||
          !isDeepStrictEqual(response.methods,['GET']) || !isDeepStrictEqual([...trace].sort(),reads.sort())) return false;
    }
  }
  if (catalog.screens[edge.action.destination]?.scenario==='provider-bucket-progress') {
    const result=edge.result;
    if (edge.action.observeThrough!=='verifying' || edge.action.kind!=='submit' || edge.action.control?.name!=='Attach bucket' ||
        !result?.destinationAudit || !edge.contracts || !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const lane of ['web','design'] as const) {
      const trip=result[lane],trace=edge.contracts[lane];
      const approve='POST approvePlan 200 digest ';
      if (!('methods' in trip) || trip.path!=='/dashboard/operations/provider-bucket' ||
          !isDeepStrictEqual(trip.methods,['POST','GET','GET','GET']) || !isDeepStrictEqual(trip.requests,[303,200,200,200]) ||
          !trace.slice(0,trace.indexOf(approve)).includes('GET getPlan 200  ') ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ') || t.startsWith('GET getOperation ')),
            [approve,'POST applyPlan 202 approvalId,digest ',...Array(lane==='web'?5:8).fill('GET getOperation 202  ')])) return false;
    }
  }
  if (edge.action.kind==='submit' && /^provider-.*-verified$/.test(catalog.screens[edge.action.destination]?.scenario??'')) {
    const result=edge.result;
    const target=catalog.screens[edge.action.destination]!.url;
    const approve='POST approvePlan 200 digest ';
    const apply='POST applyPlan 202 approvalId,digest ';
    const operation='GET getOperation 202  ';
    if (edge.action.observeThrough!=='succeeded' || !result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side],trace=edge.contracts[side];
      // Four documents and three scheduled polls. The design adapter also
      // resolves the operation for each document during projection.
      if (!('methods' in trip) || trip.path!==target ||
          !isDeepStrictEqual(trip.methods,['POST','GET','GET','GET','GET']) ||
          !isDeepStrictEqual(trip.requests,[303,200,200,200,200]) ||
          !trace.slice(0,trace.indexOf(approve)).includes('GET getPlan 200  ') ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ') || t.startsWith('GET getOperation ')),
            [approve,apply,...Array(side==='web'?7:11).fill(operation)])) return false;
    }
  }
  if (edge.action.resourceObservation) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    const task=edge.action.resourceObservation;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        !('visited' in result) || result.visited.length!==2 || result.visited[1]!=='observed:'+task ||
        catalog.screens[result.visited[0]!]?.scenario!=='provider-'+task+'-verified' ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      const operation='GET getOperation 202  ';
      const plan='GET getPlan 200  ';
      // The design decision adapter also resolves its plan and job before each page read.
      const reads=side==='web'?[operation,plan]:[plan,operation,operation,plan];
      if (!('methods' in trip) || !isDeepStrictEqual(trip.methods,['GET']) ||
          !isDeepStrictEqual(trip.requests,[200]) || trip.path!=='/dashboard/operations/provider-'+task ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || /^GET (getOperation|getPlan) /.test(t)),
            [...reads,...reads])) return false;
    }
  }
  if (edge.action.buildStep) {
    const step=edge.action.buildStep;
    const expired=step==='expired', pins=step==='pins';
    const source=buildScreens[expired?'history':pins?'built':'expired'];
    const result=edge.result, proof=result?.destinationAudit;
    if (!result || !edge.contracts || !proof || proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] ||
        proof.beforeHashes[0]!==proof.beforeHashes[1] || proof.hashes.length!==2 || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0] || edge.action.destination!==buildScreens[step] ||
        !isDeepStrictEqual(proof.matches,expired?buildFailures:[buildScreens[step]]) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,[source,repository,requested,serving,
          ...(expired?['expired']:pins?[]:['authorized','built'])])) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,pins?[]:['GET']) ||
          !isDeepStrictEqual(side.requests,pins?[]:[200]) || side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[lane].filter(t=>!t.startsWith('GET ') || t.startsWith('GET getDeployment ')),
            Array(expired||pins?1:3).fill('GET getDeployment 200  '))) return false;
    }
  }
  if (edge.action.studioPull) {
    const again=edge.action.studioPull==='again';
    const target=again?'repeat-pull':edge.action.studioPull==='missing'?'cold-redeploy-blocked':'cold-redeploy';
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !edge.contracts || !proof || proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] ||
        proof.beforeHashes[0]!==proof.beforeHashes[1] || proof.hashes.length!==2 || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0] || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        catalog.screens[edge.action.destination]?.scenario!==target) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['POST','GET']) || side.path!=='/dashboard/changes/redeploy-studio-web-staging'+(again?'-2':'') ||
          !isDeepStrictEqual(side.requests,[303,200]) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(t=>!t.startsWith('GET ') || t.startsWith('GET getPlan ')),
            ['POST planEnvironmentChange 201 action,expectedAppliedDigest ','GET getPlan 200  '])) return false;
    }
  }
  if (edge.action.integrationPlan) {
    const spec=integrationPlan(edge.action.integrationPlan);
    const result=edge.result;
    const disable=edge.action.integrationPlan.startsWith('cloudflare-disable-');
    if (disable && (!result || !('visited' in result) || result.visited?.length!==1 ||
        catalog.screens[result.visited[0]!]?.scenario!==spec.source || !cloudflareReviews.includes(edge.action.destination))) return false;
    const proof=result?.destinationAudit;
    if (!result || !edge.contracts || !proof || proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] ||
        proof.beforeHashes[0]!==proof.beforeHashes[1] || proof.hashes.length!==2 || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0] || !isDeepStrictEqual(proof.matches,disable?cloudflareReviews:[edge.action.destination]) ||
        catalog.screens[edge.action.destination]?.scenario!==spec.target) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['POST','GET']) || side.path!==spec.path ||
          !isDeepStrictEqual(side.requests,[303,200]) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(t=>!t.startsWith('GET ') || t.startsWith('GET getPlan ')),
            ['POST planIntegrationActivation 201 action,expectedRevision,package'+
              (spec.spoke?',platformId':'')+(spec.action==='disable'?'':',releaseId')+' ','GET getPlan 200  '])) return false;
    }
  }
  if (edge.action.feeSettlement) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !edge.contracts || !proof || proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] ||
        proof.beforeHashes[0]!==proof.beforeHashes[1] || proof.hashes.length!==2 || proof.hashes[0]!==proof.hashes[1] ||
        !isDeepStrictEqual(proof.matches,['dashboard-teams-fractalsynapse-seller-sales-pf-1048-refunded-ed5ec8be']) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,
          ['dashboard-operations-refund-pf-1048-fee-pending-999d3fcf','pf-1048:fee-reversed'])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('methods' in trip) || !isDeepStrictEqual(trip.methods,['GET','GET']) ||
          !isDeepStrictEqual(trip.requests,[200,200]) || trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || /^GET (getOperation|listSellerSettlements) /.test(t)),
            ['GET getOperation 202  ','GET getOperation 202  ','GET listSellerSettlements 200  '])) return false;
    }
  }
  if (edge.action.refundObservation) {
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts || result.destinationAudit.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('methods' in trip) || !isDeepStrictEqual(trip.methods,['GET']) ||
          !isDeepStrictEqual(trip.requests,[200]) || trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t.startsWith('GET getOperation ')),
            ['GET getOperation 202  ','GET getOperation 202  '])) return false;
    }
  }
  if (edge.action.label==='Disconnect registry') {
    const id='dashboard-operations-disconnect-studio-oci-studio-verified-3501ca3f';
    if (edge.action.destination!==id || edge.action.observeThrough!=='succeeded' || !edge.contracts ||
        !edge.result || !isDeepStrictEqual(edge.result.destinationAudit?.matches,[id])) return false;
    for (const side of ['web','design'] as const) {
      const trip=edge.result[side];
      if (!('methods' in trip) || trip.path!==catalog.screens[id]?.url ||
          !isDeepStrictEqual(trip.methods,['POST','GET','GET','GET','GET']) ||
          !isDeepStrictEqual(trip.requests,[303,200,200,200,200]) ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || /^GET (getPlan|getOperation) /.test(t)),
            ['GET getPlan 200  ','GET getPlan 200  ','POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',
             ...Array(7).fill('GET getOperation 202  ')])) return false;
    }
  }
  if (edge.action.label==='Review refund' || edge.action.label==='Refund payment') {
    const review=edge.action.label==='Review refund';
    const result=edge.result;
    const plan='GET getPlan 200  ', absent='GET getOperation 404  ';
    const expected=review?['POST planRefund 201 orderId,reason ',plan,absent]:
      [plan,absent,plan,'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',
       ...Array(7).fill('GET getOperation 202  ')];
    if (!result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('methods' in trip) || !isDeepStrictEqual(trip.methods,review?['POST','GET']:['POST','GET','GET','GET','GET']) ||
          !isDeepStrictEqual(trip.requests,review?[303,200]:[303,200,200,200,200]) ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || /^GET (getPlan|getOperation) /.test(t)),expected)) return false;
    }
  }
  if (edge.action.reporterInvitation) {
    const result=edge.result;
    if (!edge.contracts || !result?.passed || result.differences!==0 || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,['studio-workbench:staging','starter-web:invitation',
          'embed-support-starter-web-submit-team-credits-draft-9bb12fc2','consent-required']) ||
        !isDeepStrictEqual(result.web,result.design) || result.web.path!==catalog.screens[edge.action.destination]?.url ||
        !('methods' in result.web) || !isDeepStrictEqual(result.web.methods,['GET','GET','GET']) ||
        !isDeepStrictEqual(result.web.requests,[200,200,200])) return false;
    for (const lane of ['web','design'] as const) {
      const trace=edge.contracts[lane];
      if (trace.some(t=>!t.startsWith('GET ')) || !trace.includes('GET listDomains 200  ')) return false;
    }
  }
  if (edge.action.reporterConsent) {
    const result=edge.result;
    const grant=edge.action.reporterConsent==='grant';
    if (!result?.passed || result.differences!==0 || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,['embed-support-starter-web-submit-team-credits-draft-9bb12fc2','feedback-connect-preview',
          ...(grant?['hub-grant','empty-form']:[])]) || !isDeepStrictEqual(result.web,result.design) ||
        result.web.path!==catalog.screens[edge.action.destination]?.url || !('methods' in result.web) ||
        !('requests' in result.web) || !isDeepStrictEqual(result.web.requests,grant?[200,200,200]:[200]) ||
        !isDeepStrictEqual(result.web.methods,grant?['GET','POST','POST']:['GET'])) return false;
  }
  if (edge.action.approvedOrigin) {
    const result=edge.result;
    if (!result || !('visited' in result) || !isDeepStrictEqual(result.visited,[
        'rejected:403','product-engineering','dashboard-teams-fractalsynapse-apps-workbench-environments-staging-domains-feedback-draft-79fffe72',
        'new-session:200']) || result.web.path!==catalog.screens[edge.action.destination]?.url ||
        result.design.path!==result.web.path || catalog.screens[edge.action.destination]?.scenario!=='report-dock') return false;
  }
  if (edge.action.settlement) {
    const event=edge.action.settlement;
    const [from,to,label]=outcomes[event];
    const result=edge.result;
    const prefix='fractalsynapse/december-2026/';
    const use=['use',prefix+'147/0/0/3/3'];
    const converted=prefix+'147/0/3/0/4';
    const history=event==='one'?['one',prefix+'149/1/0/0/2']:event==='use'?use:
      event==='count'||event==='dockCount'||event==='convert'?[...use,event,converted]:
      [...use,'convert',converted,event,converted];
    const balance=event==='reverse'?'0/0/100/0/3':['release','returned','close'].includes(event)?'150/0/0/0/3':'147/3/0/0/2';
    if (!edge.contracts || !result || !('visited' in result) || !result.visited ||
        !isDeepStrictEqual(result.visited.slice(0,3).map(id=>catalog.screens[id]?.scenario),
          ['report-clarification',event==='reverse'?'report-review-paid':event==='one'?'report-review-one':'report-review','report-confirmed']) ||
        catalog.screens[result.visited[5]!]?.scenario!=='report-'+from || edge.action.label!==label ||
        !isDeepStrictEqual(result.visited.slice(3),['pf-1047',event==='one'?'reserved:1':'reserved:3',result.visited[5],
          ...(allocation(event)?history:[event,prefix+balance])]) ||
        catalog.screens[edge.action.destination]?.scenario!=='report-'+to) return false;
    for (const side of ['web','design'] as const)
      if (result[side].path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t.includes('FeedbackCredit')),
            ['GET getFeedbackCreditReview 200  ','POST approveFeedbackCredit 200 reviewDigest,teamId '])) return false;
  }
  if (edge.action.creditReturn) {
    const result=edge.result;
    const stale=edge.action.creditReturn==='stale';
    const initial=stale?'report-changed':'report-clarification';
    const expected=['GET getFeedbackCreditReview '+(stale?409:200)+'  '];
    if (!stale) expected.push('POST approveFeedbackCredit 200 reviewDigest,teamId ');
    if (!edge.contracts || !result || !('visited' in result) || !result.visited ||
        !isDeepStrictEqual(result.visited.slice(0,3).map(id=>catalog.screens[id]?.scenario),
          [initial,stale?initial:'report-review','report-'+edge.action.creditReturn]) ||
        !isDeepStrictEqual(result.visited.slice(3),['pf-1047',stale?'unallocated':'reserved:3']) ||
        catalog.screens[edge.action.destination]?.scenario!==(stale?'report-clarification':'report-reserved')) return false;
    for (const side of ['web','design'] as const)
      if (result[side].path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t.includes('FeedbackCredit')),expected)) return false;
  }
  if (edge.action.creditRequest) {
    const result=edge.result;
    const count=edge.action.creditRequest;
    const stale=catalog.screens[edge.action.destination]?.scenario==='report-stale';
    if (!result?.destinationAudit || !edge.contracts || !('visited' in result) || result.visited?.length!==4 ||
        !isDeepStrictEqual(result.visited.slice(1),['pf-1047',String(count),edge.action.paidInvoice?'paid:50':stale?'stale':'pending']) ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('methods' in trip) || trip.methods?.join()!=='GET' || trip.requests?.join()!==(stale?'409':'200') ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t.includes('FeedbackCredit')),
            ['GET getFeedbackCreditReview '+(stale?409:200)+'  '])) return false;
    }
  }
  if (edge.action.requestWorkerCode) {
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts || !result.destinationAudit.beforeHashes?.[0] ||
        result.destinationAudit.beforeHashes[0]!==result.destinationAudit.beforeHashes[1] ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('href' in trip) || trip.href!=='/support-authorization' ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          trip.methods?.join()!=='POST' || trip.requests?.join()!=='200' ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t.includes('getSupportAgent')),
            ['GET getSupportAgent 200  ','GET getSupportAgent 200  ','POST authorizeSupportAgent 200 continuation '])) return false;
    }
  }
  if (edge.action.supportConsent) {
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      const get='GET getSupportAgent 200  ';
      if (!('consent' in trip) || trip.consent!==edge.action.supportConsent ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          trip.methods.join()!=='POST,GET,GET' || trip.requests.join()!=='303,200,200' ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t.includes('getSupportAgent')),
            [get,get,'POST authorizeSupportAgent 200 continuation ',get,get])) return false;
    }
  }
  if (edge.action.recoveryLink) {
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (trip.requests?.join()!=='200' || edge.contracts[side].some(t=>!t.startsWith('GET ')) ||
          trip.path+('query' in trip ? trip.query ?? '' : '')!==catalog.screens[edge.action.destination]?.url) return false;
    }
  }
  if (edge.action.retainRecord) {
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      const trace=edge.contracts[side];
      if (trip.path!==catalog.screens[edge.action.destination]?.url) return false;
      if (edge.action.retainRecord==='hostname') {
        if (!('focus' in trip) || !trip.focus?.clicked || !trip.focus.focused ||
            trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(t=>t.includes('listSpokeDomains')),['GET listSpokeDomains 200  '])) return false;
      } else if (!('methods' in trip) || trip.methods?.join()!=='POST,GET' || trip.requests?.join()!=='303,200' ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ') || t.startsWith('GET getOrder ')),
            ['GET getOrder 200  ','POST reconcileOrder 200  ','GET getOrder 200  '])) return false;
    }
  }
  if (edge.action.focusDraftTitle) {
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('focus' in trip) || !trip.focus?.clicked || !trip.focus.focused ||
          trip.path+'?edit=1'!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t.includes('getProposalDraft')),
            ['GET getProposalDraft 200  '])) return false;
    }
  }
  if (edge.action.control?.name==='Save private draft') {
    const result=edge.result;
    const read='GET getProposalDraft 200  ';
    const write='PUT reviseProposalDraft 200 evidenceIds,feedbackIds,outcome,problem,title ';
    if (!result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('methods' in trip) || !isDeepStrictEqual(trip.methods,['POST','GET']) ||
          !isDeepStrictEqual(trip.requests,[303,200]) || trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t===read),
            [read,read,write,read])) return false;
    }
  }
  if (edge.action.validatePackage) {
    const history=packageHistory(edge.action.validatePackage,edge.action.destination);
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[history.source,edge.action.validatePackage]) ||
        !isDeepStrictEqual(result.destinationAudit.matches,history.matches)) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('entry' in trip) || trip.entry!==history.entry || !isDeepStrictEqual(trip.methods,['GET','POST']) ||
          !isDeepStrictEqual(trip.requests,[200,200]) || trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ')),
            ['POST validateIntegrationPackage '+history.status+' package,version '])) return false;
    }
  }
  if (edge.action.standaloneIssuer) {
    const result=edge.result;
    const id=edge.action.destination;
    if (!result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[id])) return false;
    for (const key of ['web','design'] as const) {
      const side=result[key];
      const statuses=id==='keycloak-update-password'?[200,303,200]:
        edge.action.control?.role==='link' && key==='web'?[303,303,200]:[303,200];
      if (!('standalone' in side) || !side.standalone || side.path!==catalog.screens[id]?.url ||
          !isDeepStrictEqual(side.requests,statuses) || !isDeepStrictEqual(side.methods,statuses.map(()=>'GET'))) return false;
    }
  }
  if (edge.action.repositoryConflict) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('conflict' in side) || side.conflict!=='studio-web' || !('methods' in side) ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,['POST']) || !isDeepStrictEqual(side.requests,[200]) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(x=>!x.startsWith('GET ') || x.includes(' getReceipt ')),
            ['GET getReceipt 200  ','GET getReceipt 200  ','POST prepareApp 409 displayName,slug,source '])) return false;
    }
  }
  if (edge.action.packageDraft || edge.action.editionDraft) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    const rejected=edge.action.packageDraft==='rejected';
    const steps=edge.action.editionDraft==='grant'?['edition @content','Edit buyerTeamId','Edit localEnd']:
      edge.action.editionDraft?['edition @content','Edit version','Edit delivery','Edit changes']:
      ['edition @content','Edit package','Edit version','Edit notes','Edit source'];
    if (edge.action.packageDraft && edge.action.packageDraft!=='verify') steps.push('Edit proof');
    if (rejected) steps.push('Submit package');
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('steps' in side) || !('methods' in side) || side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.steps,steps) ||
          !isDeepStrictEqual(side.methods,rejected?['POST']:[]) ||
          !isDeepStrictEqual(side.requests,rejected?[200]:[]) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(x=>!x.startsWith('GET ')),rejected?['POST submitIntegrationPackage 409 notes,package,proof,source,version ']:[])) return false;
    }
  }
  if (edge.action.composeDraft) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    const invalid=edge.action.composeDraft==='invalid';
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('steps' in side) || !('methods' in side) || side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.steps,['app @content','Edit displayName','Edit repository','Edit tag','Edit composePath',
            'Expand options','Edit slug',edge.action.composeDraft==='tag'?'Close options':'Edit hostingDefaultsPath',
            ...(invalid?['Submit displayName']:[])]) ||
          !isDeepStrictEqual(side.methods,invalid?['POST']:[]) ||
          !isDeepStrictEqual(side.requests,invalid?[200]:[]) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(x=>!x.startsWith('GET ')),invalid?['POST prepareApp 422 displayName,slug,source ']:[])) return false;
    }
  }
  if (edge.action.settingReview) {
    const label=edge.action.settingReview==='label';
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        proof.beforeHashes?.length!==2 || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const config='GET getConfiguration 200  ';
      const access='GET getAppAccess 200  ';
      const plan='GET getPlan 200  ';
      const trace=edge.contracts[lane].filter(x=>!x.startsWith('GET ') ||
        /^GET (getPlan|getOperation|getAppAccess|getConfiguration) /.test(x));
      const expected=label
        ? [config,config,'PUT setConfiguration 200 nonsecretValues ',
           'POST planEnvironmentChange 201 action,configurationName,expectedAppliedDigest,previousDeploymentId,service ',
           plan,...(lane==='design'?[plan]:[]),config,config]
        : [config,access,config,access,'POST planAppAccessChange 201 action,defaultRole,mode ',plan,'GET getOperation 404  ',plan,
           'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ','GET getOperation 202  ',plan,config,access];
      if (!('review' in side) || side.review!==(label?'app-2-apply_configuration':'app-1-change_enrollment') ||
          !('methods' in side) || side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,label?['POST','GET','GET','GET']:['POST','GET','POST','GET','GET']) ||
          !isDeepStrictEqual(side.requests,label?[303,200,200,200]:[303,200,303,200,200]) ||
          !isDeepStrictEqual(trace,expected)) return false;
    }
  }
  if (edge.action.settingStep) {
    const step=edge.action.settingStep;
    const edit=step==='header'||step.endsWith('-editor');
    const fragment=edit?'#'+step:step==='save-brand'?'#environment-variables':'#environment-secrets';
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        proof.beforeHashes?.length!==2 || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const writes=edge.contracts[lane].filter(x=>!x.startsWith('GET '));
      const reached=step==='header'
        ? 'draft' in side && side.draft==='Studio Field Log'
        : 'arrivalAnchor' in side && side.arrivalAnchor===fragment;
      if (!reached || !('methods' in side) || side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,edit?['GET']:['POST','GET']) ||
          !isDeepStrictEqual(side.requests,edit?[200]:[303,200]) ||
          !isDeepStrictEqual(writes,edit?[]:[step==='save-brand'?'PUT setConfiguration 200 nonsecretValues ':'PUT placeSecret 204 value '])) return false;
    }
  }
  if (edge.action.domainVisit) {
    const matches=domainVisits[edge.action.domainVisit];
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,matches) ||
        edge.action.destination!==matches[0] || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[domainVisits.source,'Domains',edge.action.domainVisit]) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('link' in side) || side.link!=='Domains' || side.path!==catalog.screens[matches[0]]?.url ||
          !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(line=>line.includes('listDomains')),['GET listDomains 200  ']) ||
          edge.contracts[lane].some(op=>!op.startsWith('GET '))) return false;
    }
  }
  if (edge.action.editionLink) {
    const entry=editionLinks[edge.action.editionLink];
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,entry.matches) ||
        edge.action.destination!==entry.target || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[entry.source,entry.name]) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    const listing=['GET getPublishingListing 200  ','GET listPublishingReleases 200  limit'];
    const expected=edge.action.editionLink==='manage'?['GET listPublishingListings 200  limit',...listing]:[...listing,...listing];
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('link' in side) || side.link!==entry.name || side.path!==catalog.screens[entry.target]?.url ||
          !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(line=>line.includes('Publishing')),expected) ||
          edge.contracts[lane].some(op=>!op.startsWith('GET '))) return false;
    }
  }
  if (edge.action.uploadChoice) {
    const choice=edge.action.uploadChoice;
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,Object.values(uploadTargets)) ||
        edge.action.destination!==uploadTargets[choice] || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-apps-new-compose-bc64150e',choice]) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('files' in side) || !isDeepStrictEqual(side.files,choice==='defaults'?[['hosting.yaml','application/yaml','services: {}\n']]:[]) ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          edge.contracts[lane].some(op=>!op.startsWith('GET '))) return false;
    }
  }
  if (edge.action.supportVisit || edge.action.workerEvent || edge.action.exactLink || edge.action.grantLoss || edge.action.importExpired) {
    const result=edge.result;
    const hashes=result?.destinationAudit?.hashes;
    if (!hashes || hashes.length!==2 || !hashes[0] || hashes[0]!==hashes[1]) return false;
    const catalogEntry=edge.action.exactLink && edge.action.destination===integrationTabs[0];
    if (catalogEntry && (!result || !('visited' in result) || !isDeepStrictEqual(result.visited,[teamMarketplace]) ||
        edge.action.control?.name!=='Integrations' || hashes[0]===result.destinationAudit?.beforeHashes?.[0])) return false;
    if (!result?.destinationAudit || !edge.contracts || result.destinationAudit.beforeHashes?.length!==2 ||
        result.destinationAudit.beforeHashes[0]!==result.destinationAudit.beforeHashes[1] ||
        !isDeepStrictEqual(result.destinationAudit.matches,catalogEntry?integrationTabs:edge.action.grantLoss==='build' || edge.action.grantLoss==='github'?expiredGithubViews:
          edge.action.supportVisit==='technical'||edge.action.supportVisit==='priority'?
          ['dashboard-teams-fractalsynapse-support-platfolio-reviews-c1d124f9','dashboard-teams-fractalsynapse-support-platfolio-reviews-team-credits-draft-c4498137']:[edge.action.destination])) return false;
    for(const lane of ['web','design'] as const) {
      const side=result[lane];
      if (edge.action.supportVisit) {
        const event=edge.action.supportVisit;
        const [from,to]=supportVisits[event];
        const name=event==='redacted'?'redacted-dns-report.txt':event==='text'?'dns-check.txt':'review-dns';
        const trace=from==='priority'?['listReviewQueue','getReview']:['listTriageReports',
          event==='fallback'?'listTriageReports':event==='priority'||event==='technical'?'listReviewQueue':'getTriageReport'];
        if (!('visited' in result) || result.visited?.length!==2 ||
            catalog.screens[result.visited[0]!]?.scenario!=='triage-'+from ||
            catalog.screens[edge.action.destination]?.scenario!=='triage-'+to ||
            result.visited[1]!==[from==='age'?'age':'team_boost',event,'0e256f54-b389-47fe-8920-9ceff2171001',name].join('|') ||
            !('steps' in side) || !isDeepStrictEqual(side.steps,event==='boost'?['support @content','Edit kind','Edit message']:
              event==='redacted'?['Download redacted-dns-report.txt','c48cbd8b84b8c0a2ec10065e1d4f444bb274084e957a254b9156c699f0c834af']:
              event==='text'?['Download dns-check.txt','b2f4fd68bd56c8841c558e98b5b539448788cb6ea5eb1b88c64ffe4cc5430eb5']:[]) ||
            !isDeepStrictEqual(edge.contracts[lane].filter(t=>t.includes('getTriageAttachment')),
              event==='redacted'||event==='text'?['GET getTriageAttachment 200  ']:[]) ||
            !isDeepStrictEqual(edge.contracts[lane].filter(t=>/^GET (listReviewQueue|getReview|listTriageReports|getTriageReport) /.test(t)).map(t=>t.split(' ')[1]),trace)) return false;
      }
      if (edge.action.workerEvent) {
        const [from,to]=workerEvents[edge.action.workerEvent];
        const steps=to==='worker'?[]:to==='configure'?['support @content','Focus yaml']:['support @content','Expand task','Scroll to selection'];
        if (!('visited' in result) || result.visited?.length!==2 ||
            catalog.screens[result.visited[0]!]?.scenario!=='triage-'+from ||
            catalog.screens[edge.action.destination]?.scenario!=='triage-'+to ||
            !result.visited[1]?.startsWith(edge.action.workerEvent+'|studio|fractalsynapse|platfolio|0e256f54-b389-47fe-8920-9ceff2171001|') ||
            !('steps' in side) || !isDeepStrictEqual(side.steps,steps) ||
            edge.contracts[lane].filter(t=>t==='GET getSupportAgent 200  ').length!==(from==='age'?1:2)) return false;
      }
      if (edge.action.grantLoss) {
        if (edge.action.grantLoss==='build') {
          if (edge.action.destination!==expiredGithubViews[1] || !('visited' in result) ||
              !isDeepStrictEqual(result.visited,[blockedBuild,'example-build:0.4.0:failed:0.3.9']) ||
              !isDeepStrictEqual(edge.contracts[lane].filter(op=>/^GET (getConnection|getDeployment) /.test(op)),
                ['GET getDeployment 200  ','GET getConnection 200  '])) return false;
        } else {
          const github=edge.action.grantLoss==='github';
          if (!('visited' in result) || catalog.screens[edge.action.destination]?.scenario!=='access-'+edge.action.grantLoss ||
              !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-connections-bd106fe5',github?'github:expired':'marketplace:revoked']) ||
              !edge.contracts[lane].includes('GET getConnection 200  ')) return false;
        }
      }
      if (edge.action.importExpired && (!('visited' in result) ||
          !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-apps-new-d5ae839b','github:expired']) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(line=>/listConnections|Github/.test(line)),['GET listConnections 200  integrationId']))) return false;
      if (edge.action.control?.record==='starterListing' &&
          (!('visited' in result) || !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-publishing-d39e0da2','starter-source:v0.2.0']) ||
           !('steps' in side) || !isDeepStrictEqual(side.steps,['edition @content','Edit changes']) ||
           !edge.contracts[lane].includes('GET resolveApp 200  '))) return false;
      if (!('link' in side) || side.link!==edge.action.control?.name ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          edge.contracts[lane].some(op=>!op.startsWith('GET '))) return false;
    }
  }
  if (edge.action.checkpointReview) {
    const audit=edge.result?.destinationAudit;
    if (!edge.contracts || !edge.result?.passed || edge.result.differences!==0 ||
        audit?.beforeHashes?.length!==2 || audit.beforeHashes[0]!==audit.beforeHashes[1] ||
        !isDeepStrictEqual(audit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=edge.result[side], trace=edge.contracts[side];
      if (!('checkpoint' in trip) || trip.checkpoint!=='2026-12-23T14:41:00Z' ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(trip.requests,[200,303,200]) || !isDeepStrictEqual(trip.methods,['GET','POST','GET']) ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ') || /^GET (getRestorePoint|getPlan) /.test(t)),[
            'GET getRestorePoint 200  ','GET getRestorePoint 200  ',
            'POST planEnvironmentChange 201 action,expectedAppliedDigest,restorePointId ','GET getPlan 200  '])) return false;
    }
  }
  if (edge.action.retainedStep) {
    const result=edge.result;
    const refresh=edge.action.retainedStep==='summary';
    if (!result?.destinationAudit || !edge.contracts || result.destinationAudit.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      const trace=edge.contracts[side];
      if (!('retainedStep' in trip) || trip.retainedStep!==edge.action.retainedStep ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(trip.methods,refresh?['GET']:['POST','GET']) ||
          !isDeepStrictEqual(trip.requests,refresh?[200]:[303,200]) ||
          !isDeepStrictEqual(trace.filter(op=>!op.startsWith('GET ')),
            refresh?[]:['POST planEnvironmentChange 201 action,expectedAppliedDigest ']) ||
          !trace.some(op=>op.startsWith('GET getEnvironment 200 ')) ||
          !refresh && !trace.includes('GET getPlan 200  ')) return false;
    }
  }
  if (edge.action.issuerNotice) {
    const result=edge.result;
    if (!result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of [result.web,result.design]) {
      if (!('issuerNotice' in side) || side.issuerNotice!==edge.action.issuerNotice ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,['GET','GET']) || !isDeepStrictEqual(side.requests,[200,200])) return false;
    }
  }
  if (edge.action.loginFailure) {
    const result=edge.result;
    if (!result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of [result.web,result.design]) {
      if (!('loginFailure' in side) || side.loginFailure!==edge.action.loginFailure ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          side.retry!==(/step=(timeout|error)$/.test(side.path!)) ||
          !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200])) return false;
    }
  }
  if (edge.action.mailEvent || edge.action.verificationMail || edge.action.identityForm) {
    const result=edge.result;
    const id=edge.action.destination;
    if (!result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[id])) return false;
    for (const side of [result.web,result.design]) {
      if (!('path' in side) || side.path!==catalog.screens[id]?.url) return false;
      if (edge.action.verificationMail || edge.action.mailEvent) {
        if (edge.action.mailEvent && (!('mailEvent' in side) || side.mailEvent!==edge.action.mailEvent)) return false;
        if (!('mailConsumed' in side) || !side.mailConsumed) return false;
      } else {
        const n=edge.action.identityForm==='recovery'?2:1;
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,Array(n).fill('GET')) ||
            !isDeepStrictEqual(side.requests,Array(n).fill(200))) return false;
      }
    }
  }
  if (edge.action.backupReturn || edge.action.control?.capturedAt) {
    const result=edge.result;
    const id=edge.action.destination;
    const review=edge.action.control?.capturedAt;
    const saved=edge.action.label==='Review the latest point after policy verification';
    if (saved && (!review || result?.destinationAudit?.beforeHashes?.length!==2 ||
        result.destinationAudit.beforeHashes[0]!==result.destinationAudit.beforeHashes[1] ||
        !edge.contracts || [edge.contracts.web,edge.contracts.design].some(trace=>!trace.includes('GET listActivity 200  limit')))) return false;
    const reads=['GET getSpokeBackupStatus 200  ','GET listSpokeRestorePoints 200  '];
    if (!edge.contracts || !result?.destinationAudit ||
        !(review?latestPoint(id,result.destinationAudit.matches,saved):isDeepStrictEqual(result.destinationAudit.matches,[id])) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,review?[...(saved?['policy:studio-recovery']:[]),'studio:latest:'+review]:['/dashboard/account']))
      return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (trace.some(line=>!line.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(line=>/^GET (getSpokeBackupStatus|listSpokeRestorePoints) /.test(line)),[...reads,...reads]) ||
          trace.filter(line=>line==='GET getProfile 200  ').length<(review?2:3)) return false;
    }
    if (catalog.screens[id]?.scenario==='admin-saved' &&
        edge.contracts.web.filter(line=>line==='GET listActivity 200  limit').length!==2) return false;
  }
  if (edge.action.acquisition) {
    const step=edge.action.acquisition;
    const id=edge.action.destination;
    const result=edge.result;
    const pinned=step==='ready' || step==='retained';
    const read=['GET getReceipt 200  ','GET getRetainedRelease 200  '];
    const list='GET listReceipts 200  limit';
    if (!edge.contracts || !result?.destinationAudit ||
        !(pinned?retainedReceipt(step,id,result.destinationAudit.matches):isDeepStrictEqual(result.destinationAudit.matches,[id]))) return false;
    if (pinned) {
      const modes=step==='ready'?['library']:['ended','update','pins','covered'];
      if (!('visited' in result) || !modes.some(mode=>isDeepStrictEqual(result.visited,['receipt:'+mode+':field-021']))) return false;
    }
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (trace.some(t=>!t.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(t=>/^GET (getReceipt|getRetainedRelease|listReceipts) /.test(t)),
            step==='library'?[...read,list]:[list,...read])) return false;
    }
  }
  if (edge.action.publisherEvent==='checkout-paused') {
    if (!edge.contracts || !edge.result?.destinationAudit ||
        !isDeepStrictEqual(edge.result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (!trace.every(t=>t.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(t=>/ (getPlatformRelease|listOffers) /.test(t)),
            ['GET listOffers 200  ','GET getPlatformRelease 200  ','GET listOffers 200  '])) return false;
    }
  }
  if (blockedPlacement(edge.action.destination)) {
    if (!edge.result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(edge.result.destinationAudit.matches,[edge.action.destination]) ||
        !('visited' in edge.result) || !isDeepStrictEqual(edge.result.visited,[
          '/dashboard/teams/fractalsynapse/marketplace?view=integrations'])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (trace.some(t=>!t.startsWith('GET ')) || !isDeepStrictEqual(trace.filter(t=>/ (listIntegrations|getIntegration|listIntegrationPackageReleases) /.test(t)),
        ['GET listIntegrationPackageReleases 200  limit','GET getIntegration 200  ','GET listIntegrations 200  limit',
        'GET listIntegrationPackageReleases 200  limit','GET getIntegration 200  '])) return false;
    }
  }
  if (edge.action.workbenchEntry) {
    const kind=edge.action.workbenchEntry;
    const invite=kind==='invitation';
    const result=edge.result;
    const path=operator+'/configuration?view=app-access';
    const statuses=kind==='denied'?[200,200,303,200,200]:[200];
    const history=[path+(invite?'&invite=1':''),...(invite?['POST inviteAppUser']:[]),
      ...(kind==='denied'?['/external/workbench?enroll=entry','/external/workbench?enroll=login']:[]),'/external/workbench?enroll='+kind];
    if (!result || !edge.contracts || !('handoff' in result) || result.handoff.kind!=='workbench-entry' ||
        !isDeepStrictEqual(result.visited,history) || !isDeepStrictEqual(result.handoff.responses,statuses) ||
        catalog.screens[edge.action.destination]?.scenario!=='enroll-'+kind) return false;
    for(const side of ['web','design'] as const) {
      const row=result[side],trace=edge.contracts[side];
      if (!('methods' in row) || row.heading!=='Configuration' || row.path!==path+(invite?'&invited=guest-1':'') ||
          !isDeepStrictEqual(row.requests,invite?[303,200,200]:[200]) ||
          !isDeepStrictEqual(row.methods,invite?['POST','GET','GET']:['GET']) ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ')),invite?['POST inviteAppUser 201 address,role ']:[])) return false;
      const read='GET listAppAccessGrants 200  ';
      if(trace.filter(t=>t===read).length!==(invite?3:2)+(side==='design'?statuses.length:0)) return false;
    }
  }
  if (edge.action.enrollment) {
    const phase=edge.action.enrollment;
    const [,,,target,event]=enrollmentStep(phase,edge.action.label);
    const statuses=!event?[200]:['login','verify','email','create','register'].includes(phase)?[303,200,200]:[303,200];
    const result=edge.result;
    if (!edge.contracts || !result || !('handoff' in result) || result.handoff.kind!=='simulated-workbench' ||
        !isDeepStrictEqual(result.handoff.responses,statuses) || !isDeepStrictEqual(result.visited,enrollmentHistory(phase,edge.action.label)) ||
        catalog.screens[edge.action.destination]?.scenario!=='enroll-'+target) return false;
    for(const side of ['web','design'] as const) {
      const row=result[side],trace=edge.contracts[side];
      if (row.path!==operator+'/configuration?view=app-access' || !isDeepStrictEqual(row.requests,[200,200,200]) ||
          !isDeepStrictEqual(row.methods,['GET','GET','GET']) || trace.some(t=>!t.startsWith('GET ')) ||
          row.heading!=='Configuration') return false;
      const grants='GET listAppAccessGrants 200  ';
      const operatorRead=['GET getAppAccess 200  ',grants];
      if (!isDeepStrictEqual(trace.filter(t=>t.includes('AppAccess')),side==='web'?[...operatorRead,...operatorRead]:
          [grants,...operatorRead,...statuses.map(()=>grants),...operatorRead])) return false;
    }
  }
  if (edge.action.integrationBrowse) {
    const step=edge.action.integrationBrowse;
    const scope=step==='private'||step==='hub'?step:'catalog';
    const source=Object.keys(catalog.screens).find(k=>catalog.screens[k]!.scenario==='store-public-all-'+scope);
    const selection=step.endsWith('-selection');
    const visits=[...(selection||step==='private'?['catalog:'+step]:[]),source,
      ...(step==='private'?['/integrations']:step==='official'?['/integrations?category=source_control_ci']:[])];
    const targets=['marketplace-integrations-github-official-ba831c7a','marketplace-integrations-github-store-listing-add17993'];
    if (!source || !edge.contracts || !edge.result?.destinationAudit || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,visits) ||
        !isDeepStrictEqual(edge.result.destinationAudit.matches,selection?[edge.action.destination]:targets) ||
        (!selection && edge.action.destination!==targets[step==='official'?0:1])) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const row=edge.result[side];
      if (!('methods' in row) || !isDeepStrictEqual(row.methods,['GET']) || !isDeepStrictEqual(row.requests,[200]) ||
          row.path!==catalog.screens[edge.action.destination]?.url || !isDeepStrictEqual(trace,[
            'GET listIntegrations 200  ',
            ...(step==='official'?['GET listIntegrations 200  category']:selection||step==='private'?['GET listIntegrations 200  ']:[]),
            ...(selection?[]:['GET getIntegration 200  ','GET listIntegrationPackageReleases 200  limit']),
          ])) return false;
    }
  }
  if (edge.action.integrationReview) {
    const event=edge.action.integrationReview;
    const start=event==='release-changed'?'decision':event==='official-published'?'official':event==='history-synced'?'queue':'history';
    const source=Object.keys(catalog.screens).find(k=>catalog.screens[k]!.scenario==='edition-review-'+start);
    const visits=start==='history'?[source]:['review:'+event,source];
    if (!source || !edge.contracts || !edge.result?.destinationAudit || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,visits) ||
        !isDeepStrictEqual(edge.result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const proof=edge.result[side];
      const trace=edge.contracts[side];
      const list='GET listIntegrationReviews 200  limit';
      const get='GET getIntegrationReview 200  ';
      if (event==='release-changed') {
        const reject='POST decideIntegrationReview 409 action,expectedDigest,expectedStatus,reason ';
        if (!('path' in proof) || proof.path!==catalog.screens[edge.action.destination]?.url ||
            !('methods' in proof) || !isDeepStrictEqual(proof.methods,['POST']) || !isDeepStrictEqual(proof.requests,[200]) ||
            !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ') || t.includes('IntegrationReview')),[get,list,get,reject,list])) return false;
        continue;
      }
      if (!('path' in proof) || proof.path!==catalog.screens[edge.action.destination]?.url ||
          !('methods' in proof) || !isDeepStrictEqual(proof.methods,['GET']) || !isDeepStrictEqual(proof.requests,[200]) ||
          trace.some(t=>!t.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(t=>t.includes('IntegrationReview')),start==='history'?[list,list,get,list]:
            event==='history-synced'?[list,list,list,list]:[get,list,list,list])) return false;
    }
  }
  if (edge.action.resumeHub) {
    const {result,contracts}=edge;
    const proof=result?.destinationAudit;
    if (!result?.passed || result.differences || !proof || !contracts ||
        !isDeepStrictEqual(proof.matches,['dashboard-ee4d911e']) || proof.hashes.length!==2 ||
        !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] || proof.beforeHashes?.length!==2 ||
        !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] || proof.hashes[0]===proof.beforeHashes[0] ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['issuer:/dashboard','design:kc-form-login','owner:hub:adrian'])) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET','GET']) || !isDeepStrictEqual(side.requests,[303,200]) ||
          side.path!=='/dashboard' || !contracts[lane].includes('GET listSpokes 200  limit') ||
          contracts[lane].some(t=>!t.startsWith('GET '))) return false;
    }
  }
  if (edge.action.dockCondition) {
    const key=edge.action.dockCondition;
    const target='report-'+key;
    const requests=key==='rejected'?['session:403']:['session:200',
      ...(key==='failed'?['submit:503']:key==='upload-retry'?['upload:503']:[])];
    if (!edge.result?.passed || edge.result.differences!==0 || !edge.contracts || edge.action.label!==dockConditions[key] ||
        catalog.screens[edge.action.destination]?.scenario!==target) return false;
    for (const lane of ['web','design'] as const) {
      const side=edge.result[lane];
      const expected={target,requests,draft:key!=='rejected',attachment:key==='upload-retry',screenshot:false};
      if (!('condition' in side) || !isDeepStrictEqual(side.condition,expected) ||
          side.path!=='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains' ||
          edge.contracts[lane].some(t=>!t.startsWith('GET '))) return false;
    }
  }
  if (edge.action.creditIntent) {
    const key=edge.action.creditIntent;
    if (key==='stale' && (!edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,['pf-1047','review-dns:3','expired','unreserved:150']))) return false;
    if (!edge.result?.passed || edge.result.differences!==0 || !edge.contracts ||
        catalog.screens[edge.action.destination]?.scenario!==(key==='stale'?'report-changed':key==='click'?'report-reserve':'report-dock-reserve')) return false;
    for (const lane of ['web','design'] as const) {
      const side=edge.result[lane];
      const expected={key,record:lane==='web'?'00000000-0000-4000-8000-000000001047':'pf-1047',
        amount:3,path:'/priority-credits/feedback/review-dns',status:200,opened:false};
      if (!('intent' in side) || !isDeepStrictEqual(side.intent,expected) ||
          side.path!=='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains' ||
          edge.contracts[lane].some(t=>!t.startsWith('GET '))) return false;
    }
  }
  if (edge.action.creditDraft) {
    const [source,target,label,before,amount]=creditDrafts[edge.action.creditDraft];
    if (!edge.result?.passed || edge.result.differences!==0 || !edge.contracts || edge.action.label!==label ||
        catalog.screens[edge.action.destination]?.scenario!==target) return false;
    for (const lane of ['web','design'] as const) {
      const side=edge.result[lane];
      const expected={source,target,before,amount,record:lane==='web'?'00000000-0000-4000-8000-000000001047':'pf-1047',
        requests:before?[]:['detail','list','messages'],state:'received',pending:false};
      if (!('draft' in side) || !isDeepStrictEqual(side.draft,expected) ||
          side.path!=='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains' ||
          edge.contracts[lane].some(t=>!t.startsWith('GET '))) return false;
    }
  }
  if (edge.action.dockEntry) {
    const key=edge.action.dockEntry;
    const [source,target,label,name]=dockEntries[key];
    const expected={source,target,name,requests:key==='mine'?[200]:key==='evidence'?[200,200]:[],
      reports:['mine','compose','evidence'].includes(key)?['pf-1047','pf-1040','pf-1024']:[],
      attached:key==='redact'||key==='together',file:key==='together',preview:key==='capture'};
    if (!edge.result?.passed || edge.result.differences!==0 || !edge.contracts || edge.action.label!==label ||
        edge.action.control?.name!==name || catalog.screens[edge.action.destination]?.scenario!==target) return false;
    for (const lane of ['web','design'] as const) {
      const side=edge.result[lane];
      if (!('entry' in side) || !isDeepStrictEqual(side.entry,expected) ||
          side.path!=='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains' ||
          edge.contracts[lane].some(t=>!t.startsWith('GET '))) return false;
    }
  }
  if (edge.action.dockStep) {
    if (!edge.result) return false;
    const {web,design}=edge.result;
    const source=edge.action.dockStep;
    const [label,kind,target,name]=dockSteps[source];
    const expected={
      source,target,name,
      requests:source==='report-files'||source==='report-upload-retry'?[200,200]:
        target==='report-sent'||source==='report-attachments'||source==='feedback'?[200]:[],
      ...(source==='report-attachments' && {digest:'60196295b74f8b0288bd296810d7126c4f1ceb00be7355c868aefd7f3738f37a'}),
      screenshot:['report-dock-attachment','report-redacted','report-preview'].includes(source),
      files:target==='report-files'||source==='report-dock-attachment'?
        [['domain-details.txt','text/plain','CNAME preview.studio.example']]:[],
    };
    if (edge.action.label!==label || edge.action.kind!==kind || !('dock' in web) || !isDeepStrictEqual(web.dock,expected)) return false;
    if (!('dock' in web && 'dock' in design && web.dock && design.dock) ||
        web.dock.source!==edge.action.dockStep || web.dock.target!==catalog.screens[edge.action.destination]?.scenario ||
        !isDeepStrictEqual(web.dock,design.dock) || web.path!==(['hub','feedback','feedback-submit'].includes(edge.action.dockStep)?'/dashboard/teams/fractalsynapse':
          '/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains') || web.path!==design.path) return false;
  }
  if (edge.action.addressMail) {
    const id=edge.action.destination;
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[id])) return false;
    for (const side of ['web','design'] as const) {
      const response=result[side];
      const trace=edge.contracts[side];
      if (!('path' in response) || response.path!==catalog.screens[id]?.url || !('methods' in response) ||
          !isDeepStrictEqual(response.methods,['POST','GET','GET','GET','GET']) ||
          !isDeepStrictEqual(response.requests,[303,200,200,303,200]) ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ')),[
            'POST sendEmailVerification 200  ','POST confirmEmailVerification 200 frameNonce,handoff,issuer,origin '])) return false;
    }
  }
  if (edge.action.accountStep) {
    const step=edge.action.accountStep;
    const result=edge.result;
    const event=edge.action.accountEvent;
    const visits=event?['account:'+event]:[];
    if (step==='unlink') visits.push('web:unlink:cancel:permalink','design:unlink:cancel:permalink');
    if (step==='offline') visits.push('/dashboard/account/password');
    if (!edge.contracts || !result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !isDeepStrictEqual('visited' in result?result.visited??[]:[],visits)) return false;
    const writes=step==='linked'?['POST createContinuation 200 routeId ','POST beginHubLink 200 continuation ',
      'POST confirmHubLink 204 code,issuer,state ']:step==='offline'?['POST sendPasswordReset 503  ']:
      step==='reset'?['POST sendPasswordReset 200  ']:[];
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      const reads={password:'GET listEmails 200  ',offline:'GET listEmails 200  ',reset:'GET listEmails 200  ',
        settings:'GET getTeam 200  ',linked:'GET getFederation 200  ',disabled:'GET getFederation 200  ',
        unlink:'GET getFederation 200  ',alerts:'GET getNotificationPreferences 503  '};
      if (step==='unlink' && trace.filter(line=>line===reads.unlink).length!==2) return false;
      if (!trace.includes(reads[step]) || !isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),writes)) return false;
    }
  }
  if (edge.action.accessStep) {
    const submit=edge.action.accessStep==='approve' || edge.action.accessStep==='deny';
    const result=edge.result;
    if (!edge.contracts || !result || !('visited' in result) || result.visited?.length!==2 ||
        catalog.screens[result.visited[0]!]?.scenario!==(submit?'service-review':edge.action.accessStep==='queue'?'service-requested':'service-approve') ||
        result.visited[1]!=='identity:workbench:staging:'+edge.action.accessStep ||
        ((submit || edge.action.accessStep==='queue') && result.destinationAudit?.beforeHashes?.length!==2) ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const r=result[side],trace=edge.contracts[side];
      if (!isDeepStrictEqual(r.requests,submit?[303,200]:[200,200]) ||
          !('methods' in r) || !isDeepStrictEqual(r.methods,submit?['POST','GET']:['GET','GET']) ||
          !isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),submit?['POST decideBindingRequest 200 decision ']:[]) ||
          (!submit && !trace.includes('GET listBindings 200  limit')) ||
          (edge.action.accessStep==='queue' && !trace.includes('GET listServiceRequests 200  '))) return false;
    }
  }
  if (edge.action.dependencyVisit) {
    const event=edge.action.dependencyVisit;
    const result=edge.result;
    const audit=result?.destinationAudit;
    const {source,destination}=dependencyVisits[event];
    const observed=['pending','verified','recheck','successor'].includes(event);
    if (!result || !audit || !edge.contracts || audit.beforeHashes?.length!==2 ||
        audit.beforeHashes[0]!==audit.beforeHashes[1] || audit.hashes.length!==2 || audit.hashes[0]!==audit.hashes[1] ||
        (audit.beforeHashes[0]===audit.hashes[0])!==(event==='recheck') ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,[...(observed?['observation:'+event]:[]),source,'service:'+event]) ||
        edge.action.destination!==destination || !isDeepStrictEqual(audit.matches,dependencyMatches(event))) return false;
    for(const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane];
      if (!('dependency' in side) || side.dependency!==event ||
          side.methods.join()!==(event==='moved'?'GET,GET':'GET') || side.requests.join()!==(event==='moved'?'200,200':'200') ||
          side.path!==catalog.screens[destination]?.url || trace.some(op=>!op.startsWith('GET '))) return false;
      if (event==='moved') {
        if (!trace.includes('GET listBindings 200  limit') || !trace.includes('GET listServiceRequests 200  ')) return false;
      } else if (trace.filter(op=>op.startsWith(observed?'GET listBindings 200 ':'GET listProvidedServices 200 ')).length<2) return false;
    }
  }
  if (edge.action.resumeObservation) {
    const result=edge.result;
    const blocked=edge.action.resumeObservation==='identity-down';
    const source=blocked?'dashboard-changes-resume-workbench-staging-review-retained-e06e5590':'dashboard-operations-resume-workbench-staging-96af84af';
    const audit=result?.destinationAudit;
    if (!result || !audit || !edge.contracts || audit.beforeHashes?.length!==2 ||
        audit.beforeHashes[0]!==audit.beforeHashes[1] || audit.hashes.length!==2 ||
        audit.hashes[0]!==audit.hashes[1] || audit.beforeHashes.includes(audit.hashes[0]!) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,[source,'resume:'+edge.action.resumeObservation]) ||
        !isDeepStrictEqual(audit.matches,[edge.action.destination])) return false;
    for(const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane];
      if (!('methods' in side) || side.methods?.join()!=='GET' || side.requests?.join()!=='200' ||
          side.path!==catalog.screens[edge.action.destination]?.url || trace.some(op=>!op.startsWith('GET ')) ||
          trace.filter(op=>op.startsWith(blocked?'GET getPlan 200 ':'GET getOperation 202 ')).length!==2) return false;
    }
  }
  if (edge.action.receiptCopy) {
    const result=edge.result;
    const audit=result?.destinationAudit;
    if (!result || !audit || !edge.contracts || audit.beforeHashes?.length!==2 ||
        audit.beforeHashes[0]!==audit.beforeHashes[1] || audit.hashes.length!==2 ||
        audit.hashes[0]!==audit.hashes[1] || audit.beforeHashes.includes(audit.hashes[0]!) ||
        (edge.action.receiptCopy==='original'
          ? !retainedReceipt('retained',edge.action.destination,audit.matches) ||
            !('visited' in result) || !isDeepStrictEqual(result.visited,['PF-1048:field-021:verified_offline'])
          : !isDeepStrictEqual(audit.matches,[edge.action.destination]))) return false;
    for (const lane of ['web','design'] as const) {
      const trip=result[lane];
      const trace=edge.contracts[lane];
      if (!('registry' in trip) || trip.registry!==edge.action.receiptCopy ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(trip.methods,['POST','GET','GET','GET']) ||
          !isDeepStrictEqual(trip.requests,[303,200,200,200]) ||
          !isDeepStrictEqual(trace.filter(op=>!op.startsWith('GET ') ||
            /^GET (getReceipt|getRetainedRelease|getOperation|getPlan) /.test(op)),[
              'GET getReceipt 200  ','GET getRetainedRelease 200  ','GET getReceipt 200  ',
              'POST retainRelease 202 registryMode ',
              'GET getOperation 202  ','GET getPlan 200  ','GET getOperation 202  ','GET getPlan 200  ',
              'GET getReceipt 200  ','GET getRetainedRelease 200  ',
            ])) return false;
    }
  }
  if (edge.action.composeDeployment) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !proof || !edge.contracts || !isDeepStrictEqual(proof.matches,fieldSourceViews) ||
        edge.action.destination!==fieldSourceViews[0] || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-apps-field-notes-environments-staging-ad53d8a8','field-notes-staging:381f7ac']) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for(const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('commit' in side) || side.commit!=='381f7ac' || side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.requests,[200,200]) || !isDeepStrictEqual(side.methods,['GET','GET']) ||
          edge.contracts[lane].some(op=>!op.startsWith('GET ')) ||
          !isDeepStrictEqual(edge.contracts[lane].filter(op=>/^GET (listEnvironmentDeployments|getDeployment) /.test(op)),
            ['GET listEnvironmentDeployments 200  limit','GET getDeployment 200  ','GET listEnvironmentDeployments 200  limit'])) return false;
    }
  }
  if (edge.action.receiptEvent==='login') {
    const result=edge.result;
    const source=buyerSource('login');
    if (!edge.contracts || !result?.passed || result.differences!==0 || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[source,'PF-1048:private-link','gateway:303','issuer:private','session:adrian',
          catalog.screens[source]!.url]) || !isDeepStrictEqual(result.web,result.design) ||
        result.web.path!==catalog.screens[edge.action.destination]?.url || !('methods' in result.web) ||
        !isDeepStrictEqual(result.web.methods,['GET','GET','GET']) ||
        !isDeepStrictEqual(result.web.requests,[200,200,200])) return false;
    for (const lane of ['web','design'] as const) {
      const trace=edge.contracts[lane];
      if (trace.some(t=>!t.startsWith('GET ')) || trace.filter(t=>t==='GET getReceipt 200  ').length!==2) return false;
    }
  } else if (edge.action.receiptEvent) {
    const result=edge.result;
    const audit=result?.destinationAudit;
    if (!audit || audit.beforeHashes?.length!==2 || audit.beforeHashes[0]!==audit.beforeHashes[1] ||
        audit.hashes.length!==2 || audit.hashes[0]!==audit.hashes[1] || audit.beforeHashes.includes(audit.hashes[0]!) ||
        !result || !edge.contracts || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[buyerSource(edge.action.receiptEvent),'receipt:'+edge.action.receiptEvent]) ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (edge.action.receiptEvent==='applied' && (!edge.contracts[side].includes('GET getDeployment 200  ') ||
          !edge.contracts[side].includes('GET getReceipt 200  '))) return false;
      if (trip.path!==catalog.screens[edge.action.destination]?.url || trip.requests?.join()!=='200,200' ||
          !('methods' in trip) || trip.methods?.join()!=='GET,GET' || edge.contracts[side].some(line=>!line.startsWith('GET ')))
        return false;
    }
  }
  if (edge.action.decisionNotice || edge.action.ownerObservation || edge.action.settingNotice || edge.action.providerNotice || edge.action.sourceNotice || edge.action.sellerNotice) {
    const result=edge.result;
    const event=(edge.action.decisionNotice??edge.action.ownerObservation??edge.action.settingNotice??edge.action.providerNotice??edge.action.sourceNotice??edge.action.sellerNotice)!;
    const statement=edge.action.sellerNotice && sellerEvents[edge.action.sellerNotice];
    const publication=edge.action.sourceNotice && sourceNotices[edge.action.sourceNotice];
    const setting=edge.action.settingNotice && settingDetails(edge.action.settingNotice);
    const observation=edge.action.ownerObservation && observationDetails(edge.action.ownerObservation);
    const id=edge.action.destination;
    const proof=result?.destinationAudit;
    if (!result || !edge.contracts || !('visited' in result) || !result.visited ||
        result.visited.length!==2 || result.visited[1]!=='decision:'+event ||
        !catalog.screens[result.visited[0]!]?.actions?.some(a=>(a.decisionNotice??a.ownerObservation??a.settingNotice??a.providerNotice??a.sourceNotice??a.sellerNotice)===event && a.destination===id) ||
        catalog.screens[id]?.scenario!==(observation?.scenario??setting?.scenario??publication?.scenario??statement?.[1]??event) ||
        !('decision' in result.web) || !('decision' in result.design) ||
        !isDeepStrictEqual(result.web.decision,result.design.decision)) return false;
    const acquired=event==='review-stage-field-notes-022-ready-to-apply';
    if (acquired) {
      const pins=['field-021','field-022'].map(key=>'sha256:'+createHash('sha256').update('web-'+key).digest('hex'));
      if (id!=='dashboard-changes-stage-field-notes-022-ready-to-apply-c05c973e' ||
          result.visited[0]!=='dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-022-acquired-fc2959de' ||
          result.web.decision.reference!=='stage-field-notes-022 · ready' ||
          result.web.decision.scope!=='Product Engineering · product-engineering-field-notes · staging' ||
          !isDeepStrictEqual(result.web.prepared,pins) || !isDeepStrictEqual(result.design.prepared,pins)) return false;
    }
    const packageReceipt=event==='job-export-workbench-staging-package-ready';
    if (packageReceipt) {
      if (id!=='dashboard-operations-export-workbench-staging-package-ready-dc93080d' ||
          result.visited[0]!=='dashboard-teams-product-engineering-apps-workbench-environments-staging-913ab4e5' ||
          result.web.decision.reference!=='export-workbench-staging · waiting' ||
          result.web.decision.scope!=='Product Engineering · product-engineering-workbench · staging' ||
          !isDeepStrictEqual(result.web.prepared,result.design.prepared) || result.web.prepared?.length!==2 ||
          !/^waiting:[a-f0-9]{64}$/.test(result.web.prepared[0]!) ||
          !/^sha256:[a-f0-9]{64}$/.test(result.web.prepared[1]!)) return false;
      for (const trace of [edge.contracts.web,edge.contracts.design]) {
        if (!isDeepStrictEqual(trace.filter(t=>/ (getOperation|getAppHandover) /.test(t)),
            ['GET getOperation 202  ','GET getAppHandover 200  '])) return false;
      }
    }
    const sellerPair=event==='monthly-active' || event==='sale-posted';
    if (statement) {
      const {scope,reference,digest}=result.web.decision;
      if (!edge.action.sellerNotice || digest!==expectedStatement(edge.action.sellerNotice) || scope!==sellerScope || reference!==statement[3] || !/^[a-f0-9]{64}\/[a-f0-9]{64}$/.test(digest) ||
          catalog.screens[result.visited[0]!]?.scenario!==statement[0] ||
          (event==='seller-pricing' && result.visited[0]!=='dashboard-teams-fractalsynapse-c58a1a61') ||
          (sellerPair && (id!==sellerViews[event==='monthly-active'?0:1] || digest.slice(0,64)===digest.slice(65))) ||
          !proof?.beforeHashes?.[0] || !proof.hashes[0] || proof.hashes[0]===proof.beforeHashes[0]) return false;
    } else if (sellerPair) return false;
    const image=event==='hosting-image-source';
    if (image || event==='hosting-defaults') {
      if ((image && id!==studioImageViews[0]) || result.visited[0]!=='dashboard-teams-product-engineering-apps-new-d5ae839b' ||
          result.web.decision.scope!=='Product Engineering · staging' ||
          !/^product-engineering-studio-web\/staging · sha256:[a-f0-9]{64}$/.test(result.web.decision.reference) ||
          !isDeepStrictEqual(result.web.prepared,[image?'web · From Compose':'platfolio/hosting.yaml']) ||
          !isDeepStrictEqual(result.web.prepared,result.design.prepared)) return false;
    }
    const prepared=event==='hosting-prepared';
    const studioDraft=prepared || event==='hosting-staging';
    if (studioDraft && (edge.action.settingNotice!==event || id!==studioDraftViews[prepared?1:0] ||
        result.web.decision.scope!=='Product Engineering · staging' ||
        !(prepared?/^product-engineering-studio-web\/staging · CI · sha256:[a-f0-9]{64}$/:
          /^product-engineering-studio-web\/staging · sha256:[a-f0-9]{64}$/).test(result.web.decision.reference))) return false;
    if (observation?.protectedRelay) {
      if (!('beforeHashes' in result) || result.beforeHashes?.length!==2 ||
          !result.beforeHashes[0] || result.beforeHashes[0]!==result.beforeHashes[1]) return false;
    } else if (!proof || !isDeepStrictEqual(proof.matches,image?studioImageViews:acquired?['dashboard-changes-stage-field-notes-022-ed442cfc',id]:packageReceipt?['dashboard-operations-export-workbench-staging-b641525e',id]:sellerPair?sellerViews:studioDraft?studioDraftViews:[id]) ||
        proof.beforeHashes?.length!==2 || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || proof.hashes[0]!==proof.hashes[1]) return false;
    const checks=['images','data','identity','dependencies','health'];
    const count=event==='job-export-workbench-staging-destination-checklist'?1:
      event==='job-export-workbench-staging-cutover-checklist'?4:
      event==='job-export-workbench-staging-destination-checks-complete'?5:0;
    if (!isDeepStrictEqual(result.web.decision.checks,checks.slice(0,count))) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane];
      const grant=edge.action.providerNotice;
      if (statement && ['getSeller','listSellerSettlements','listSellerOffers'].some(op=>
        trace.filter(line=>line==='GET '+op+' 200  ').length!==(event==='seller-pricing'?1:2))) return false;
      const operation=statement?'GET getSeller 200  ':grant?(grant.endsWith('-review')?'GET getPlan 200  ':'GET getConfiguration 200  '):publication?(publication.scenario==='app-acquire'?'GET resolveTeam 200  ':'GET getReceipt 200  '):setting?(setting.history?'GET getDeployment 200  ':setting.inspection?'GET getAppComposeSource 200  ':'GET getConfiguration 200  '):observation?(observation.recovery?'GET getSpokeBackupStatus 200  ':observation.update?'GET getWorkspaceUpdates 200  ':observation.identity?'GET getFederation 200  ':observation.mail?'GET getMail 200  ':'GET getSetup 200  '):
        event.startsWith('job-')?'GET getOperation 202  ':'GET getPlan 200  ';
      if (publication && (trace.filter(line=>line===operation).length!==(publication.scenario==='app-acquire'?2:1) ||
          !('prepared' in side) || !isDeepStrictEqual(side.prepared,{
            'app-acquire':[],
            'app-paid':['app @content','Edit displayName','Edit slug'],
            'app-starter':['app @content','Edit displayName','Edit repository','Edit slug'],
            'app-organization':['app @content','Edit displayName','Edit repositoryName','Expand options','Edit slug','Close options'],
          }[publication.scenario]))) return false;
      if (setting?.inspection && ['GET getApp 200  ','GET getAppDeploymentDefinition 200  ','GET getAppComposeSource 200  '].some(
        read=>trace.filter(line=>line===read).length!==1)) return false;
      if (setting?.history && (trace.filter(line=>line===operation).length!==(event==='hosting-running'?2:1) ||
          result.web.decision.reference!==setting.path.split('/').at(-1)+(event==='hosting-recovered'?' · 9c1f4c2':' · 88db17a') ||
          result.web.decision.scope!=='Product Engineering · staging')) return false;
      if (setting && !setting.inspection && !setting.history && ['GET getConfiguration 200  ','GET getAppDeploymentDefinition 200  ','GET getEnvironment 200  '].some(
        read=>trace.filter(line=>line===read).length!==(setting.source==='app-choose'?1:2))) return false;
      if (observation) {
        if (observation.recovery) {
          const inventory=['GET getSetup 200  ','GET getSpokeBackupStatus 200  ','GET listSpokeRestorePoints 200  '];
          const reads=trace.filter(line=>/^GET (getSetup|getSpokeBackupStatus|listSpokeRestorePoints) /.test(line));
          const expected=[...inventory,...inventory];
          if (event!=='invalid') expected.push('GET getSetup 200  ');
          if (!isDeepStrictEqual(reads,expected)) return false;
        }
        const expected=observation.recovery?2:observation.mail || observation.identity ? 4 : observation.source==='admin-hub'?1:observation.update?2:3;
        if (trace.filter(line=>line===operation).length!==expected) return false;
      }
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET','GET']) ||
          !isDeepStrictEqual(side.requests,[200,200]) || side.path!==catalog.screens[id]?.url ||
          trace.some(op=>!op.startsWith('GET ')) || !trace.includes(operation)) return false;
    }
  }
  if (edge.action.agentNotice) {
    const result=edge.result;
    const audit=result?.destinationAudit;
    if (!audit || audit.beforeHashes?.length!==2 || audit.beforeHashes[0]!==audit.beforeHashes[1] ||
        audit.hashes.length!==2 || audit.hashes[0]!==audit.hashes[1] || audit.beforeHashes.includes(audit.hashes[0]!) ||
        !result || !edge.contracts || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[notices[edge.action.agentNotice].source,'agent:'+edge.action.agentNotice]) ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (edge.action.receiptEvent==='applied' && (!edge.contracts[side].includes('GET getDeployment 200  ') ||
          !edge.contracts[side].includes('GET getReceipt 200  '))) return false;
      if (trip.path!==catalog.screens[edge.action.destination]?.url || trip.requests?.join()!=='200,200' ||
          !('methods' in trip) || trip.methods?.join()!=='GET,GET' || edge.contracts[side].some(line=>!line.startsWith('GET ')))
        return false;
    }
  }
  if (edge.action.recoveryAlert) {
    const result=edge.result;
    if (!result || !edge.contracts || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[edge.action.recoveryAlert.startsWith('worker-')?
          'dashboard-teams-product-engineering-apps-workbench-environments-staging-dependencies-fa648fd1':'dashboard-teams-product-engineering-apps-workbench-9c521e1f','recovery:'+edge.action.recoveryAlert]) ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (edge.action.receiptEvent==='applied' && (!edge.contracts[side].includes('GET getDeployment 200  ') ||
          !edge.contracts[side].includes('GET getReceipt 200  '))) return false;
      if (trip.path!==catalog.screens[edge.action.destination]?.url || trip.requests?.join()!=='200,200' ||
          !('methods' in trip) || trip.methods?.join()!=='GET,GET' || edge.contracts[side].some(line=>!line.startsWith('GET ')))
        return false;
    }
  }
  if (edge.action.notification==='saved-platforms') {
    const result=edge.result;
    if (!edge.contracts || !result || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-marketplace-b75ee433','notification:saved-platforms']) ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const r=result[side];
      if (r.path!=='/dashboard/teams/product-engineering/marketplace?view=platforms' ||
          !isDeepStrictEqual(r.requests,[200,200]) || !('methods' in r) || !isDeepStrictEqual(r.methods,['GET','GET']) ||
          edge.contracts[side].some(line=>!line.startsWith('GET '))) return false;
    }
  }
  if (edge.action.orderEvent) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !edge.contracts || !proof || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        !('visited' in result) || result.visited.length!==2 || result.visited[1]!=='order:'+edge.action.orderEvent ||
        !catalog.screens[result.visited[0]!]?.actions?.some(a=>a.orderEvent===edge.action.orderEvent && a.destination===edge.action.destination) ||
        proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] || proof.beforeHashes[0]!==proof.beforeHashes[1] ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0]) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane].filter(op=>!op.startsWith('GET ') || /^GET (getOrder|listOrderInvoices) /.test(op));
      const reads=['GET getOrder 200  ','GET listOrderInvoices 200  '];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['POST','GET']) || !isDeepStrictEqual(side.requests,[303,200]) ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(trace,[...reads,'POST reconcileOrder 200  ',...reads])) return false;
    }
  }
  if (edge.action.saveListing) {
    const {result,contracts}=edge;
    const proof=result?.destinationAudit;
    if (!contracts || !result || !proof || proof.beforeHashes?.length!==2 || !proof.beforeHashes[0] ||
        proof.beforeHashes[0]!==proof.beforeHashes[1] || proof.hashes.length!==2 || proof.hashes[0]!==proof.hashes[1] ||
        proof.beforeHashes[0]===proof.hashes[0] || !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['POST','GET']) ||
          side.path!==studioMail.retired.path || !isDeepStrictEqual(side.requests,[303,200]) ||
          !isDeepStrictEqual(contracts[lane].filter(t=>!t.startsWith('GET ')),['PUT updateListing 200 kind,slug,summary,title '])) return false;
    }
  }
  if (edge.action.cancelOnboarding) {
    const audit=edge.result?.destinationAudit;
    if (!edge.contracts || !edge.result || !audit || edge.action.destination!==onboardingViews[0] ||
        !isDeepStrictEqual(audit.matches,onboardingViews) || !isDeepStrictEqual(audit.beforeHashes,audit.hashes) ||
        audit.hashes.length!==2 || !audit.hashes[0] || audit.hashes[0]!==audit.hashes[1]) return false;
    for (const lane of ['web','design'] as const) {
      const side=edge.result[lane];
      const calls=edge.contracts[lane];
      if (!('onboarding' in side) || !isDeepStrictEqual(side.onboarding,['onboard','Cancel','not_connected']) ||
          !isDeepStrictEqual(side.methods,['POST','GET','POST','GET']) || side.path!=='/dashboard/teams/fractalsynapse/seller' ||
          !isDeepStrictEqual(side.requests,[303,200,303,200]) ||
          !isDeepStrictEqual(calls.filter(t=>!t.startsWith('GET ')),['POST beginSellerOnboarding 200 continuation ']) ||
          !isDeepStrictEqual(calls.filter(t=>t.startsWith('GET getSeller ')),Array(2).fill('GET getSeller 200  '))) return false;
    }
  }
  if (edge.action.studioMail) {
    const {result,contracts}=edge;
    const kind=edge.action.studioMail;
    const {destination,path}=studioMail[kind];
    const evidence=kind==='checked'?result && 'relayEvidence' in result && result.relayEvidence:result?.destinationAudit;
    if (!contracts || !result || !evidence || edge.action.destination!==destination ||
        !(kind==='launch-placement' || kind==='launch-verified'?launchHistoryPair(kind,destination,evidence.matches):
          isDeepStrictEqual(evidence.matches,sandboxNotice(kind)?sandboxViews(kind):harborNotice(kind)?harborViews(kind):releaseNotice(kind)?releaseViews(kind):acquisitionNotice(kind)?acquisitionViews(kind):kind==='publication'?fieldSourceViews:kind==='treedx'?['publishing-tagged-compose','publishing-tagged-compose-blocked']:kind==='seller-not-connected'?onboardingViews:kind==='launch-connect'?expiredLaunchViews:kind==='access-overview'?overviewViews:
          kind==='domain-verified'?dnsStates('verified'):kind==='domain-needed'?dnsStates('needed'):[destination])) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['web','design'].map(s=>s+':studio:'+kind))) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane], trace=contracts[lane];
      const listing=studioMail[kind].scenario.startsWith('edition-');
      if (domainNotice(kind)) {
        const calls=trace.filter(t=>/ (resolveApp|listEnvironments|getHostingMappings|listDomains) /.test(t));
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==domainContext(kind).path || trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(calls,['GET resolveApp 200  ','GET listEnvironments 200  limit',
              'GET getHostingMappings 200  ','GET listDomains 200  '])) return false;
        continue;
      }
      if (kind==='workbench') {
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(t=>/Publishing/.test(t)),Array(2).fill('GET listPublishingListings 200  limit'))) return false;
        continue;
      }
      if (kind==='publication') {
        if (!('publicationCommit' in side) || side.publicationCommit!=='381f7ac' || side.path!==path ||
            !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            trace.some(t=>!t.startsWith('GET ')) || !isDeepStrictEqual(trace.filter(t=>/ (listPublishingListings|getDeployment|listEnvironmentDeployments) /.test(t)),
            ['GET listPublishingListings 200  limit','GET getDeployment 200  ','GET listEnvironmentDeployments 200  limit'])) return false;
        continue;
      }
      if (sandboxNotice(kind)) {
        const reads=trace.filter(t=>!t.startsWith('GET ')||t.includes(' listSpokeDomains '));
        if (!('methods' in side)||side.path!==sandboxMail[kind].path||!isDeepStrictEqual(side.methods,['GET'])||
            !isDeepStrictEqual(side.requests,[200])||!isDeepStrictEqual(reads,['GET listSpokeDomains 200  '])) return false;
        continue;
      }
      if (harborNotice(kind)) {
        const reads=trace.filter(t=>!t.startsWith('GET ')||/ (listOrders|getOrder|listOrderInvoices|quoteOffer) /.test(t));
        if (!('methods' in side)||side.path!==harborMail[kind].path||!isDeepStrictEqual(side.methods,['GET'])||
            !isDeepStrictEqual(side.requests,[200])||!isDeepStrictEqual(reads,['GET listOrders 200  ',
              ...(kind==='harbor-quote'?['GET listOrders 200  ','GET quoteOffer 200  ']:['GET getOrder 200  ','GET listOrderInvoices 200  '])])) return false;
        continue;
      }
      if (releaseNotice(kind)) {
        const blocked=kind==='oci-unavailable' || kind==='oci-private';
        if (!('publicationHistory' in side) || side.publicationHistory!==releaseMail[kind].record ||
            (kind==='grant-buyer' && !isDeepStrictEqual(side.steps,['Focus empty buyer team'])) ||
            side.path!==path || !isDeepStrictEqual(side.methods,blocked?['GET','POST']:['GET']) ||
            !isDeepStrictEqual(side.requests,blocked?[200,200]:[200]) ||
            !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ')),blocked?['POST draftRelease 409 changes,delivery,deploymentId,listingId,visibility ']:[])) return false;
        continue;
      }
      if (acquisitionNotice(kind)) {
        if (!('acquisition' in side) || side.acquisition!==acquisitionMail[kind].record ||
            side.path!==path || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(t=>/^GET (getReceipt|getRetainedRelease|getDeployment|listReceipts) /.test(t)),
              [...(kind==='field-update'?['GET getDeployment 200  ','GET listReceipts 200  limit']:
                  kind==='field-pins'?['GET listReceipts 200  limit']:['GET getReceipt 200  ','GET getRetainedRelease 200  ']),
                'GET listReceipts 200  limit'])) return false;
        continue;
      }
      if (kind==='team-backups') {
        if (!('methods' in side) || side.path!==path || !isDeepStrictEqual(side.methods,['GET']) ||
            !isDeepStrictEqual(side.requests,[200]) || trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(t=>/ (getEnvironment|getDeployment|getMail|getBackupStatus|listRestorePoints) /.test(t)),
              ['GET getEnvironment 200  ','GET getDeployment 200  ','GET getMail 403  ','GET getBackupStatus 200  ',
                ...Array(5).fill('GET listRestorePoints 200  limit'),'GET getMail 200  '])) return false;
        continue;
      }
      if (kind==='removed-directory' || kind==='publisher-directory') {
        const read=kind==='removed-directory'?'GET listSpokes 200  ':'GET listPublishingListings 200  limit';
        if (!('methods' in side) || side.path!==path || !isDeepStrictEqual(side.methods,['GET']) ||
            !isDeepStrictEqual(side.requests,[200]) || trace.some(t=>!t.startsWith('GET ')) ||
            trace.filter(t=>t===read).length!==2) return false;
        if (kind==='removed-directory' && !isDeepStrictEqual(trace.filter(t=>t.startsWith('GET getMail ')),['GET getMail 403  ','GET getMail 200  '])) return false;
        continue;
      }
      if (kind==='active-grant') {
        const reads=['GET listAgentGrants 200  ','GET listAgentApiKeys 200  '];
        if (!('methods' in side) || side.path!==path || !isDeepStrictEqual(side.methods,['GET']) ||
            !isDeepStrictEqual(side.requests,[200]) || !isDeepStrictEqual(trace.filter(line=>line.includes('Agent')),[...reads,...reads]) ||
            !isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ') || line.includes('listActivity')),['GET listActivity 200  limit']))
          return false;
        continue;
      }
      if (kind==='treedx') {
        const reads=trace.filter(t=>!t.startsWith('GET ') || / (getPublishingListing|listPublishingReleases|listGithubRepositoryTags) /.test(t));
        if (!('methods' in side) || side.path!==path || !isDeepStrictEqual(side.methods,['GET']) ||
            !isDeepStrictEqual(side.requests,[200]) || !isDeepStrictEqual(reads,['GET getPublishingListing 200  ',
              'GET listPublishingReleases 200  limit','GET listGithubRepositoryTags 200  limit,repository'])) return false;
        continue;
      }
      if (kind==='buyer-statement') {
        const calls=trace.filter(line=>!line.startsWith('GET ') || / (listOrders|quoteOffer|resolveTeam) /.test(line));
        if (!('methods' in side) || side.path!==path || !isDeepStrictEqual(side.methods,['GET']) ||
            !isDeepStrictEqual(side.requests,[200]) || !isDeepStrictEqual(calls,['GET resolveTeam 200  ','GET listOrders 200  '])) return false;
        continue;
      }
      if (buyerNotice(kind)) {
        const calls=trace.filter(line=>!line.startsWith('GET ') || / (listOrders|quoteOffer) /.test(line));
        if (!('methods' in side) || side.path!==path || !isDeepStrictEqual(side.methods,['GET']) ||
            !isDeepStrictEqual(side.requests,[200]) ||
            !isDeepStrictEqual(calls,['GET listOrders 200  ','GET listOrders 200  ','GET quoteOffer 200  '])) return false;
        continue;
      }
      if (eligibilityNotice(kind)) {
        const calls=trace.filter(line=>!line.startsWith('GET ') || / (listTeams|getFeedbackCreditReview) /.test(line));
        const teams='GET listTeams 200  limit';
        if (!('methods' in side) || side.path!==path || !isDeepStrictEqual(side.methods,['GET']) ||
            !isDeepStrictEqual(side.requests,[200]) || !isDeepStrictEqual(calls,kind==='funding-invitation'?
              [teams,'GET getFeedbackCreditReview 200  ',teams]:[teams,teams])) return false;
        continue;
      }
      if (sellerHistoryNotice(kind)) {
        if (!('ledger' in side) || side.ledger!==(kind==='seller-not-connected'?'empty':ledger) || side.statement!==kind || side.path!==path ||
            !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(t=>/ (getSeller|listSellerSettlements|listSellerOffers) /.test(t)),
              ['GET getSeller 200  ','GET listSellerSettlements 200  ','GET listSellerOffers 200  ']) ||
            (kind==='seller-draft-saved' && !trace.includes('GET listActivity 200  limit'))) return false;
        continue;
      }
      if (fleetNotice(kind)) {
        const {detail,operation}=fleetMail[kind];
        if (!('fleetDetail' in side) || side.fleetDetail!==detail || side.path!==path ||
            !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            trace.some(t=>!t.startsWith('GET ')) || trace.filter(t=>t===operation).length!==1 ||
            (kind==='fleet-delegation' && !trace.includes('GET getPlan 200  '))) return false;
        continue;
      }
      if (launchNotice(kind)) {
        const receipt={
          'launch-placement':'internal-platfolio · 0.1.3 · sha256:'+'3'.repeat(64),
          'launch-verified':'internal-platfolio · 0.1.3 · verified https://studio-sandbox.studio.example',
          'launch-resume':'internal-platfolio · 0.1.3 · project confirmed, verification pending',
          'launch-blocked':'Studio Sandbox · 0.1.2 · installation failed',
          'launch-reconnect':'Studio Sandbox · 0.1.2 · project authorization expired',
        }[kind];
        if (!('launchRecord' in side) || side.launchRecord!==receipt || side.path!==path ||
            !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            trace.some(t=>!t.startsWith('GET ')) || !trace.includes(launchMail[kind].operation) ||
            !trace.includes('GET getSpokePackage 200  teamId')) return false;
        continue;
      }
      if (billingNotice(kind)) {
        if (!('statement' in side) || side.statement!==statement(kind).record ||
            (kind==='development-credits-payment-recovered' && !trace.includes('GET listActivity 200  limit')) ||
            !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(t=>!t.startsWith('GET '))) return false;
        // The preview validates the selected billing period through invoiceInputs before rendering.
        const history=kind==='development-invoices';
        if (!isDeepStrictEqual(trace.filter(t=>/ (getTeamCredits|listSubscriptions|getContributorPreference) /.test(t) ||
            (history && t.includes(' listOrderInvoices '))),[
          ...(history && lane==='design'?['GET listOrderInvoices 200  ','GET getTeamCredits 200  ']:[]),
          'GET getTeamCredits 200  ','GET listSubscriptions 200  ','GET getContributorPreference 200  ',
          ...(history?['GET listOrderInvoices 200  ']:[]),
        ])) return false;
        continue;
      }
      if (supportNotice(kind)) {
        const review=kind==='triage-overlap'||kind==='triage-released';
        const read=review?'GET getReview 200  ':kind==='triage-age'?'GET listTriageReports 200  ':'GET getProposalDraft 200  ';
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(t=>!t.startsWith('GET ')) ||
            (kind==='triage-released' && !trace.includes('GET listActivity 200  limit')) ||
            !isDeepStrictEqual(trace.filter(t=>/ (listTriageReports|getProposalDraft|getReview) /.test(t)),[read])) return false;
        continue;
      }
      if (kind==='owner-invitation') {
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(t=>!t.startsWith('GET ') || t.includes('getSetup')) ||
            !trace.includes('GET listTeams 200  limit')) return false;
        continue;
      }
      if (kind==='pairing') {
        if (!('pairingDigest' in side) || side.pairingDigest!=='sha256:'+'8'.repeat(64) ||
            side.path!==path || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(t=>t.includes('MarketplacePairing')),['GET getMarketplacePairingReview 200  '])) return false;
        continue;
      }
      if (reviewerNotice(kind)) {
        const list='GET listIntegrationReviews 200  limit';
        const get='GET getIntegrationReview 200  ';
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(t=>t.includes('IntegrationReview')),[kind==='review-queue'?list:get,list])) return false;
        continue;
      }
      if (connectionNotice(kind)) {
        const overview=['GET listConnections 200  limit','GET listServerFabrics 200  limit'];
        if (kind==='launch-connect') {
          if (destination!==expiredLaunchViews[0] || !('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) ||
              !isDeepStrictEqual(side.requests,[200]) || side.path!==path || trace.some(op=>!op.startsWith('GET ')) ||
              !isDeepStrictEqual(trace.filter(op=>/^GET (listConnections|listServerFabrics|listSpokePackages) /.test(op)),
                [...overview,'GET listSpokePackages 200  limit,teamId','GET listConnections 200  integrationId,limit'])) return false;
          continue;
        }
        const credential=kind==='access-mismatch' || kind==='access-token';
        const mismatch=kind==='access-mismatch';
        if (credential && (!('steps' in side) || !isDeepStrictEqual(side.steps,
          ['credential @content','Enter synthetic workspace token',...(mismatch?['Check token']:[])]) ||
          !isDeepStrictEqual(trace.filter(op=>/^GET (getConnection|getVault) /.test(op)),
            Array(mismatch?2:1).fill(['GET getConnection 200  ','GET getVault 200  ']).flat()))) return false;
        const reads=mismatch?['GET getConnection 200  ','GET getConnection 200  ']:kind==='access-enable'?overview:kind==='access-overview'?[overview[0],'GET getRegistry 200  ',overview[1]]:['GET getConnection 200  '];
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ')),kind==='access-mismatch'?
              ['POST prepareRailwayWorkspaceTokenReview 409 action,encryptedHandoff ']:[]) ||
            !isDeepStrictEqual(trace.filter(op=>/^GET (listConnections|listServerFabrics|getRegistry|getConnection) /.test(op)),[...overview,...reads])) return false;
        continue;
      }
      if (packageNotice(kind)) {
        const {hub}=packageContext(kind);
        const inventory=['listIntegrationActivations',hub?'listStagingIntegrationCandidates':'listApps'];
        // The disconnect projection loads the record before the gateway reads
        // the same plan. Both reads must succeed without an approval or write.
        const reads=kind==='spoke-cloudflare-disconnect' && lane==='design'?['getPlan','getPlan']:
          path.includes('/changes/')?['getPlan']:kind==='hub-northline-unavailable'?
          ['listIntegrationActivations','listIntegrationPackageReleases','getIntegration']:inventory;
        const expected=[...inventory,...reads].map(op=>'GET '+op+' 200  '+(['getPlan','getIntegration'].includes(op)?'':'limit'));
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(t=>!t.startsWith('GET ')) ||
            !isDeepStrictEqual(trace.filter(op=>/^GET (listIntegrationActivations|listStagingIntegrationCandidates|listApps|getPlan|getIntegration|listIntegrationPackageReleases) /.test(op)),expected)) return false;
        continue;
      }
      if (kind==='preferences') {
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(op=>!op.startsWith('GET ')) ||
            trace.indexOf('GET getSetup 200  ')<0 || trace.indexOf('GET getFederation 200  ')<=trace.indexOf('GET getSetup 200  ') ||
            trace.indexOf('GET getNotificationPreferences 200  ')<=trace.indexOf('GET getFederation 200  ') ||
            trace.indexOf('GET listNotificationRules 200  limit')<=trace.indexOf('GET getNotificationPreferences 200  ')) return false;
        continue;
      }
      if (studioMail[kind].scenario.startsWith('admin-')) {
        const op=kind==='verified'?'GET getSpokeBackupStatus 200  ':kind==='checked'?'GET getWorkspaceUpdates 200  ':'GET getFederation 200  ';
        if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
            side.path!==path || trace.some(t=>!t.startsWith('GET ')) || trace.filter(t=>t===op).length!==(kind==='local'?4:2) ||
            trace.filter(t=>t==='GET listActivity 200  limit').length!==(kind==='local'?0:1) ||
            trace.filter(t=>t==='GET getSession 200  ').length!==(lane==='web'?2:0) ||
            trace.filter(t=>t==='GET getSetup 200  ').length!==2) return false;
        continue;
      }
      const reads=listing?['GET getPublishingListing 200  ','GET listPublishingReleases 200  limit']:['GET getRegistry 200  ','GET listRegistryKeys 200  '];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          side.path!==path || trace.some(t=>!t.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(t=>listing?/Publishing/.test(t):/Registry/.test(t)),[...reads,...reads])) return false;
    }
  }
  if (edge.action.ballotMail) {
    const {result,contracts}=edge;
    const kind=edge.action.ballotMail;
    const {destination,path}=ballotMail[kind];
    const expected=merger(kind)?[ballotMail['merge-result'].destination,ballotMail.merged.destination]:[destination];
    if (!contracts || !result?.destinationAudit || edge.action.destination!==destination ||
        !isDeepStrictEqual(result.destinationAudit.matches,expected) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['web','design'].map(s=>s+':ballot:'+kind))) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane], trace=contracts[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          side.path!==path || trace.some(t=>!t.startsWith('GET ')) ||
          (publicNotice(kind) && (!('notice' in side) || side.notice!==proposalNotice(kind))) ||
          trace.filter(t=>t==='GET getTeamBallot 200  ').length!==(ownerLink(kind)||publicNotice(kind)?1:2) ||
          (merger(kind)?trace.filter(t=>t==='GET getProposal 200  ').length!==3:!trace.some(t=>t.startsWith('GET listTeamPriorityProposals 200 '))) ||
          (ownerLink(kind)?!trace.includes('GET resolveTeam 200  '):recognition(kind)?trace.filter(t=>t==='GET listContributors 200  ').length!==1:!trace.some(t=>t==='GET getProposal 200  '))) return false;
    }
  }
  if (edge.action.publisherMail) {
    const result=edge.result;
    const kind=edge.action.publisherMail;
    const proof=kind==='issuer'?result && 'relayEvidence' in result && result.relayEvidence:result?.destinationAudit;
    if (!edge.contracts || !result || !proof || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['web','design'].map(s=>s+':publisher:'+kind))) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane];
      const connections=kind==='connections';
      const start=trace.indexOf(kind==='issuer' || kind==='personal'?'GET getFederation 200  ':kind==='directory'?'GET discoverServices 200  teamId':connections?'GET listConnections 200  limit':'GET listPublishingListings 200  limit');
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          side.path!==hubPath(kind) || trace.some(op=>!op.startsWith('GET ')) || start<0 ||
          (kind==='personal' ?
            trace.indexOf('GET getSetup 200  ')<0 || trace.indexOf('GET getSetup 200  ')>=start ||
            trace.lastIndexOf('GET getProfile 200  ')<=trace.lastIndexOf('GET getFederation 200  ') ||
            trace.at(-1)!=='GET getMail 403  ' :
          kind==='issuer' ?
            trace.indexOf('GET getSetup 200  ')<0 || trace.indexOf('GET getSetup 200  ')>=start ||
            trace.lastIndexOf('GET getFederation 200  ')>=trace.indexOf('GET listIntegrationReviews 200  limit') ||
            trace.filter(op=>op==='GET listIntegrationReviews 200  limit').length!==1 :
          kind==='directory' ? !isDeepStrictEqual(trace.slice(start).filter(op=>!op.startsWith('GET get')),
            ['GET discoverServices 200  teamId','GET listPlatforms 200  ']) ||
            trace.lastIndexOf('GET getSession 200  ')>start || trace.at(-1)!=='GET listPlatforms 200  ' :
          kind==='pricing' ? ['getSeller','listSellerSettlements','listSellerOffers'].some(op=>
            trace.indexOf('GET '+op+' 200  ')<=start || trace.filter(line=>line==='GET '+op+' 200  ').length!==1) :
          connections ? trace.filter(op=>op==='GET listConnections 200  limit').length!==2 ||
            trace.indexOf('GET getRegistry 200  ')<=start ||
            trace.indexOf('GET getRegistry 200  ')>=trace.lastIndexOf('GET listConnections 200  limit') :
            trace.indexOf('GET listIntegrationSubmissions 200  limit')<=start)) return false;
    }
  }
  if (edge.action.backupMail) {
    const result=edge.result;
    const kind=edge.action.backupMail;
    if (!edge.contracts || !result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['web','design'].map(s=>s+':fractal-studio:backup:'+kind))) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          side.path!=='/dashboard/administration/recovery' || trace.some(op=>!op.startsWith('GET ')) ||
          !trace.includes('GET getSpokeBackupStatus 200  ') || !trace.includes('GET listSpokeRestorePoints 200  ') ||
          trace.findIndex(t=>t.startsWith('GET listSpokes 200 '))<0 ||
          trace.findIndex(t=>t.startsWith('GET listSpokes 200 '))>=trace.indexOf('GET getSpokeBackupStatus 200  ')) return false;
    }
  }
  if (edge.action.privateInvitation) {
    const id=edge.action.destination;
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[id]) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['web:fractal-studio:workbench','design:fractal-studio:workbench'])) return false;
    for (const side of ['web','design'] as const) {
      const response=result[side];
      const trace=edge.contracts[side];
      if (!('path' in response) || response.path!==catalog.screens[id]?.url ||
          !('methods' in response) || !isDeepStrictEqual(response.methods,['GET']) ||
          !isDeepStrictEqual(response.requests,[200]) || trace.some(t=>!t.startsWith('GET ')) ||
          trace.filter(t=>t==='GET listInvitations 200  ').length!==2 ||
          trace.lastIndexOf('GET listInvitations 200  ')<=trace.lastIndexOf('GET listSpokes 200  limit')) return false;
    }
  }
  if (edge.action.privateTeam) {
    const step=edge.action.privateTeam;
    const result=edge.result;
    const accept=step==='accept';
    const id=edge.action.destination;
    if (!edge.contracts || !result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[id]) ||
        !isDeepStrictEqual('visited' in result?result.visited??[]:[],step==='deployment'
          ? ['/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging']:[])) return false;
    for (const side of ['web','design'] as const) {
      const response=result[side];
      const trace=edge.contracts[side];
      const read={overview:'listApps',members:'listMembers',invitations:'listTeamInvitations',
        deployment:'getDeployment',accept:'getEnvironment'}[step];
      if (!('path' in response) || response.path!==catalog.screens[id]?.url ||
          !('methods' in response) || !isDeepStrictEqual(response.methods,accept?['POST','GET']:['GET']) ||
          !isDeepStrictEqual(response.requests,accept?[303,200]:[200]) ||
          !trace.some(t=>t.startsWith('GET '+read+' 200 ')) ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ')),accept?['POST acceptInvitation 200  ']:[])) return false;
    }
  }
  if (edge.action.teamEvent || edge.action.reviewOwner || edge.action.control?.record==='invitation') {
    const event=edge.action.teamEvent;
    const sandbox=event==='sandbox-railway'||event==='sandbox-runner';
    const result=edge.result;
    const id=edge.action.destination;
    if (!edge.contracts || !result?.destinationAudit || !(sandbox?sandboxMatches(event,id,result.destinationAudit.matches):isDeepStrictEqual(result.destinationAudit.matches,[id])) ||
        !isDeepStrictEqual('visited' in result?result.visited??[]:[],sandbox?sandboxVisits(event):
          event==='invite-recalled'?['web:invitation:missing','design:invitation:missing','team:invite-recalled']:event?['team:'+event]:[])) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const response=result[side];
      if (trace.some(t=>!t.startsWith('GET ')) || !('path' in response) ||
          response.path!==catalog.screens[id]?.url || !('methods' in response) ||
          !isDeepStrictEqual(response.methods,['GET']) || !isDeepStrictEqual(response.requests,event==='invite-recalled'?[404]:[200])) return false;
      if (event==='sandbox-owner') {
        const reads=trace.filter(line=>/^GET (getOperation|getPlan|getSpoke|getSpokePackage) /.test(line));
        // The operation page reads the plan and workspace in a single Promise.all.
        reads.splice(1,2,...reads.slice(1,3).sort());
        if (!isDeepStrictEqual(reads,['GET getOperation 202  ','GET getPlan 200  ','GET getSpoke 200  ',
            'GET getSpokePackage 200  teamId','GET getSpoke 200  ','GET getSpokePackage 200  teamId'])) return false;
      } else if (sandbox || event==='sandbox-running') {
        if (sandbox) {
          const checks=trace.filter(line=>/^GET (getConnection|getServerRunner|getSharedServerFleet|getSpoke) /.test(line));
          if (!isDeepStrictEqual(checks,[event==='sandbox-railway'?'GET getConnection 200  ':'GET getSharedServerFleet 200  ','GET getSpoke 200  '])) return false;
        }
        if (!trace.includes('GET getSpoke 200  ') || !trace.includes('GET getSpokePackage 200  teamId')) return false;
      } else if (edge.action.reviewOwner || event==='ownership-transferred') {
        if (!trace.includes('GET listMembers 200  ') ||
            trace.filter(t=>t==='GET getMember 200  ').length!==(edge.action.reviewOwner?1:0)) return false;
      } else if (trace.filter(t=>t==='GET listInvitations 200  ').length!==(event==='invited-again'?1:event==='invite-recalled'?3:2)) return false;
    }
  }
  if (edge.action.label==='Pay invoice on Stripe') {
    const id=edge.action.destination;
    if (!edge.contracts || !edge.result?.destinationAudit ||
        !isDeepStrictEqual(edge.result.destinationAudit.matches,[id])) return false;
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const trace=edge.contracts[side];
      if (!('path' in result) || result.path!==catalog.screens[id]?.url ||
          !('methods' in result) || !isDeepStrictEqual(result.methods,['GET','POST','GET','GET']) ||
          !isDeepStrictEqual(result.requests,[200,303,200,200]) || trace.some(t=>!t.startsWith('GET ')) ||
          trace.filter(t=>t==='GET listSubscriptions 200  ').length!==3 ||
          ['getTeamCredits','listOrderInvoices'].some(op=>
            trace.filter(t=>t==='GET '+op+' 200  ').length!==(side==='web'?3:6))) return false;
    }
  }
  if (edge.action.label==='Verify registry connection') {
    const result=edge.result;
    const audit=result?.destinationAudit;
    if (!edge.contracts || !result || !audit || audit.beforeHashes?.length!==2 ||
        audit.beforeHashes[0]!==audit.beforeHashes[1] || !isDeepStrictEqual(audit.matches,[edge.action.destination])) return false;
    const read=['GET getRegistry 200  ','GET listRegistryKeys 200  '];
    for(const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane].filter(op=>!op.startsWith('GET ') || /[Rr]egistry|getOperation/.test(op));
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['POST','GET','GET']) ||
          !isDeepStrictEqual(side.requests,[303,200,200]) ||
          !isDeepStrictEqual(trace,[...read,...read,'POST attachExistingRegistry 202 digest,encryptedHandoff,origin,repository ',
            'GET getOperation 202  ',...read])) return false;
    }
  }
  if (edge.action.label==='Inspect the included registry through Connections') {
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit || !('visited' in result) ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-connections-bd106fe5'])) return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      const trace=edge.contracts[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['GET']) || !isDeepStrictEqual(side.requests,[200]) ||
          trace.some(op=>!op.startsWith('GET ')) || !trace.some(op=>op.startsWith('GET listRegistryKeys 200 '))) return false;
    }
  }
  if (edge.action.destination==='managed-app-hosting-repair') {
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit || !('visited' in result) ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !isDeepStrictEqual(result.visited,['dashboard-teams-product-engineering-connections-bd106fe5'])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (trace.some(line=>!line.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(line=>/^GET (getConnection|getVault) /.test(line)),
            ['GET getConnection 200  ','GET getVault 200  '])) return false;
    }
  }
  if (edge.action.starterImport) {
    const preparing=edge.action.starterImport==='prepare';
    const id=preparing?'managed-app-starter-review':'managed-app-starter-configure';
    const result=edge.result;
    const path='/dashboard/teams/product-engineering/marketplace/acquisitions';
    if (!edge.contracts || !result?.destinationAudit || edge.action.destination!==id ||
        !isDeepStrictEqual(result.destinationAudit.matches,[id]) ||
        !isDeepStrictEqual('visited' in result?result.visited??[]:[],
          preparing?[]:['managed-app-catalog',path,path+'/starter-web'])) return false;
    const draft=['GET getApp 200  ','GET getAppDeploymentDefinition 200  ','GET getAppComposeSource 200  '];
    const receipt=['GET getReceipt 200  ','GET listConnections 200  integrationId'];
    for (const side of ['web','design'] as const) {
      const response=result[side];
      if (!('path' in response) || response.path!==catalog.screens[id]?.url ||
          !('methods' in response) || !isDeepStrictEqual(response.methods,preparing?['POST','GET']:['GET']) ||
          !isDeepStrictEqual(response.requests,preparing?[303,200]:[200])) return false;
      const trace=edge.contracts[side].filter(t=>!t.startsWith('GET ') ||
        /^GET (getApp|getAppDeploymentDefinition|getAppComposeSource|getReceipt|listConnections|listPlatforms|listReceipts) /.test(t));
      if (!isDeepStrictEqual(trace,preparing
        ? [...receipt,...receipt,'POST prepareApp 202 displayName,slug,source ',...draft]
        : [...draft,'GET listPlatforms 200  limit','GET listReceipts 200  limit','GET getReceipt 200  ',...receipt])) return false;
    }
  }
  if (edge.action.label==='Start from the Starter Web receipt') {
    const result=edge.result;
    const path='/dashboard/teams/product-engineering/marketplace/acquisitions';
    if (!edge.contracts || !result?.destinationAudit || !('visited' in result) ||
        !isDeepStrictEqual(result.destinationAudit.matches,['managed-app-starter-configure']) ||
        !isDeepStrictEqual(result.visited,[path,path+'/starter-web'])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (trace.some(line=>!line.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(line=>/^GET (listReceipts|getReceipt|listConnections) /.test(line)),
            ['GET listReceipts 200  limit','GET getReceipt 200  ','GET getReceipt 200  ','GET listConnections 200  integrationId']))
        return false;
    }
  }
  if (edge.action.serviceEvent) {
    const result=edge.result;
    const via=edge.action.via?.map(step=>'screen' in step?step.screen:step.path)??[];
    if (!edge.contracts || !result || !result.destinationAudit || !('visited' in result) ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !isDeepStrictEqual(result.visited,['provider:'+edge.action.serviceEvent,
          ...(edge.action.serviceEvent==='realm-unconfigured'?['realm:unconfigured','realm:saved']:[]),...via])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (edge.action.serviceEvent==='realm-unconfigured') {
        const save='PUT configureIdentityProvider 200 deploymentId,provision,realm ';
        const read='GET getIdentityProviderSetup 200  ';
        if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[save]) ||
            trace.slice(0,trace.indexOf(save)).filter(line=>line===read).length!==2 ||
            trace.slice(trace.indexOf(save)+1).filter(line=>line===read).length!==1 ||
            trace.lastIndexOf('GET discoverServices 200  limit,teamId')<=trace.lastIndexOf(read) ||
            !trace.includes('GET getAppDeploymentDefinition 200  ')) return false;
        continue;
      }
      if (trace.some(line=>!line.startsWith('GET ')) || (edge.action.serviceEvent==='identity-renamed'
            ? !trace.includes('GET getConfiguration 200  ') || trace.filter(line=>line==='GET getAppDeploymentDefinition 200  ').length<2
            : !trace.includes('GET discoverServices 200  limit,teamId')) ||
          !trace.includes('GET getAppDeploymentDefinition 200  ')) return false;
    }
  }
  if (edge.action.destination==='dashboard-teams-product-engineering-apps-studio-web-environments-staging-configuration-label-verified-34d286f7' && edge.action.previousDestination) {
    const result=edge.result;
    if (!edge.contracts || !result || !result.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['config-studio-label'])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design])
      if (trace.some(line=>!line.startsWith('GET ')) ||
          trace.filter(line=>line==='GET getConfiguration 200  ').length!==3) return false;
  }
  if (edge.action.configurationApp) {
    const result=edge.result;
    const id=edge.action.destination;
    const via=edge.action.via?.map(step=>'screen' in step?step.screen:step.path)??[];
    if (!edge.contracts || !result || !result.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,[id]) ||
        !isDeepStrictEqual('visited' in result ? result.visited??[] : [],via)) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const proof=result[side];
      if (trace.some(line=>!line.startsWith('GET ')) || !trace.includes('GET getConfiguration 200  ') ||
          !trace.includes('GET getAppDeploymentDefinition 200  ') || !('path' in proof) ||
          proof.path!==catalog.screens[id]?.url || !isDeepStrictEqual(proof.requests,[200])) return false;
    }
  }
  if (edge.action.localJourney) {
    const admin=edge.action.localJourney==='administration';
    const connected=edge.action.localJourney==='connected';
    const via=admin?'/dashboard/account':connected?'/dashboard/setup':'/dashboard/teams/product-engineering';
    if (!edge.contracts || !edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,[via])) return false;
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const trace=edge.contracts[side];
      if (!('path' in result) || result.path!==(admin?'/dashboard/administration':'/dashboard') ||
          !isDeepStrictEqual(result.requests,[200]) || trace.some(line=>!line.startsWith('GET '))) return false;
      if (admin) {
        const hub=catalog.screens[edge.action.destination]!.scenario==='admin-hub';
        const check=hub?'GET listIntegrationReviews 200  limit':'GET getWorkspaceUpdates 200  ';
        if (!edge.action.inspectRelay || trace.filter(line=>line===check).length!==2 ||
            trace.filter(line=>line==='GET getMail 200  ').length<2 ||
            trace.filter(line=>line==='GET getProfile 200  ').length<3) return false;
      } else {
        const start=trace.indexOf(connected?'GET getMarketplaceConnection 200  ':'GET resolveTeam 200  ');
        if (start<0 || trace.lastIndexOf('GET listTeams 200  limit')<=start ||
            trace.lastIndexOf('GET getInstallation 200  ')<=start ||
            (connected && (!trace.includes('GET getRegistry 200  ') || trace.lastIndexOf('GET getSetup 200  ')<=start)))
          return false;
      }
    }
  }
  if (edge.action.integrationOwner) {
    if (!edge.contracts || !edge.result) return false;
    const reads=['GET getIntegration 200  ','GET listIntegrationPackageReleases 200  limit',
      'GET listTeams 200  limit','GET getInstallation 200  '];
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const result=edge.result[side];
      if (trace.some(line=>!line.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(line=>reads.includes(line)),[...reads,...reads]) ||
          !('requests' in result) || !isDeepStrictEqual(result.requests,[200])) return false;
    }
  }
  if (edge.action.hubRelease) {
    const managed=edge.action.hubRelease!=='starter-web/0.1.0';
    const seed=edge.action.hubRelease==='treeseed/0.1.0';
    const pins=releasePaths(edge.action.hubRelease);
    const picker=managed?pins.picker:'/marketplace/starter-web/releases/0.1.0/deploy';
    const login='/sign-in?'+new URLSearchParams({next:picker});
    const visited=['web:guest:303:'+login,'design:guest:303:'+login];
    const app='/dashboard/teams/product-engineering/apps/'+(seed?'research-library':'treedx');
    const env=app+'/environments/production';
    const path=managed?env+'/configuration':picker;
    if (managed) {
      if (edge.action.destination!==(seed?'managed-app-install':'managed-app-provider-configure')) return false;
      visited.push(picker,pins.dashboard,pins.review,'dashboard-teams-product-engineering-apps-510aa6c7',app,env,path);
    }
    if (!edge.contracts || !edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,visited)) return false;
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const trace=edge.contracts[side];
      if (!('path' in result) || result.path!==path || !('requests' in result) || !isDeepStrictEqual(result.requests,[200]) ||
          trace.some(line=>!line.startsWith('GET ')) || !trace.includes('GET getPlatformRelease 200  ') ||
          !trace.includes('GET listTeams 200  limit') || !trace.includes('GET listSpokes 200  limit')) return false;
      if (managed) {
        const pickerRead=trace.indexOf('GET listSpokes 200  limit');
        const teamRead=trace.lastIndexOf('GET getPlatformRelease 200  ');
        const draft=trace.lastIndexOf('GET resolveApp 200  ');
        if (trace.indexOf('GET getPlatformRelease 200  ')>=pickerRead || teamRead<=pickerRead ||
            draft<=teamRead || trace.lastIndexOf('GET getAppReleaseRecipe 200  definitionDigest')<=draft)
          return false;
      }
    }
  }
  if (edge.action.destination==='dashboard-teams-fractalsynapse-publishing-published-4b840460') {
    const editor='/dashboard/teams/fractalsynapse/publishing/field-notes';
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts || edge.action.control?.record!=='publishedRelease' ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,[editor])) return false;
    for (const key of ['web','design'] as const) {
      const side=result[key];
      if (!('editor' in side) || side.editor!==editor || side.path!==editor+'?release=0.2.1' ||
          !isDeepStrictEqual(side.requests,[200,200]) || !isDeepStrictEqual(side.methods,['GET','GET']) ||
          edge.contracts[key].some(line=>!line.startsWith('GET '))) return false;
    }
  } else if (edge.action.control?.record==='listing') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!proof || !edge.contracts || !publicationMatches(edge.action.destination,proof.matches) ||
        !edge.result || !('visited' in edge.result) || edge.result.visited?.at(-1)!=='field-notes:published-delivery') return false;
    for (const trace of [edge.contracts.web,edge.contracts.design])
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ') || /^GET (getPublishingListing|listPublishingReleases) /.test(line)),
          ['GET getPublishingListing 200  ','GET listPublishingReleases 200  limit'])) return false;
  }
  if (edge.action.pairingApproval || edge.action.shortlistLink) {
    const pairing=edge.action.pairingApproval;
    const result=edge.result;
    if (!edge.contracts || !result || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[pairing?'fractalsynapse:studio-sandbox:approved':'northstar-studio:guided-custom-domains']) ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination]) ||
        (pairing && result.destinationAudit?.beforeHashes?.length!==2)) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      if (!isDeepStrictEqual(result[side].requests,pairing?[303,200]:[200]) ||
          !isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),pairing?['POST approveMarketplacePairing 200 reviewDigest ']:[]) ||
          (pairing && trace.filter(line=>line==='GET getMarketplacePairingReview 200  ').length!==2)) return false;
    }
  }
  if (edge.action.pinReview) {
    const reviewing=edge.action.pinReview==='inspect';
    const result=edge.result;
    if (!edge.contracts || !result || !('visited' in result) || !result.visited ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination]) ||
        !isDeepStrictEqual(result.visited,[reviewing?'dashboard-teams-fractalsynapse-spokes-studio-sandbox-updated-8ddda053':
          'studio-sandbox-previous-review','installed:0.1.3','proposed:0.1.2',...(reviewing?['returned:0.1.3']:[])])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),reviewing?workspaceWrites('update'):[]) ||
          !trace.includes('GET getSpokePackage 200  teamId')) return false;
    }
  }
  if (edge.action.workspacePlan) {
    const step=edge.action.workspacePlan;
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    const provider=step==='railway'?sandboxVisits('sandbox-railway').slice(0,2):[];
    const id=(step==='update'||step==='railway'?'update':'launch')+'-studio-sandbox';
    if (!proof || !edge.contracts || !workspacePair(step,edge.action.destination,proof.matches) ||
        !edge.result || !('visited' in edge.result) || !isDeepStrictEqual(edge.result.visited,[...provider,'workspace-plan:'+id+':'+step])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (step==='railway' && !isDeepStrictEqual(trace.filter(line=>line.includes('getConnection ') || !line.startsWith('GET ')),
          ['GET getConnection 200  ',...workspaceWrites(step)])) return false;
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),workspaceWrites(step))) return false;
    }
  }
  if (edge.action.destination==='dashboard-teams-fractalsynapse-connections-registry-rotate-key-98ed15fc') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    const read=['GET getRegistry 200  ','GET listRegistryKeys 200  '];
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      if (!('arrivalAnchor' in result && result.arrivalAnchor==='#create-key') || !isDeepStrictEqual(result.requests,[200]) ||
          !isDeepStrictEqual(edge.contracts[side].filter(v=>!v.startsWith('GET ') || v.includes('Registry')),[...read,...read]))
        return false;
    }
  }
  if (edge.action.destination==='workbench-staging-restored-lifecycle') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const reads=edge.contracts[side].filter(v=>!v.startsWith('GET ') ||
        /^GET (getOperation|getPlan|getEnvironment|listRestorePoints|getBackupStatus) /.test(v));
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,[200]) ||
          !isDeepStrictEqual(reads,['GET getOperation 202  ','GET getPlan 200  ','GET getPlan 200  ',
            'GET getEnvironment 200  ','GET listRestorePoints 200  ','GET getBackupStatus 200  '])) return false;
    }
  }
  const handover=edge.action.destination==='dashboard-operations-export-workbench-staging-b641525e';
  if (edge.action.agentStep) {
    const step=edge.action.agentStep;
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        (step!=='apply' && proof.beforeHashes?.length!==2) ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    const writes=step==='approve'?['POST approvePlan 200 digest ']:step==='apply'?['POST applyPlan 202 approvalId,digest ']:
      step==='resume'?['POST retryOperation 202  ']:[];
    const requests=step==='apply'?[200,200,200]:writes.length?[303,200]:[200];
    for (const side of ['web','design'] as const) {
      const row=edge.result[side];
      if (!('requests' in row) || !isDeepStrictEqual(row.requests,requests) ||
          !isDeepStrictEqual(edge.contracts[side].filter(v=>!v.startsWith('GET ')),writes)) return false;
    }
  }
  if (edge.action.agentApply) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const row=edge.result[side];
      const trace=edge.contracts[side].filter(v=>!v.startsWith('GET '));
      if (!('requests' in row) || !isDeepStrictEqual(row.requests,[303,200,200,200,200]) ||
          !isDeepStrictEqual(trace,['POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest '])) return false;
    }
  }
  if (edge.action.observeThrough==='waiting' || handover) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    const matches=[edge.action.destination];
    if (handover) matches.push('dashboard-operations-export-workbench-staging-package-ready-dc93080d');
    if (!edge.result?.passed || !edge.contracts || !proof || !isDeepStrictEqual(proof.matches,matches)) return false;
    if (handover && (!('visited' in edge.result) || edge.result.visited?.length!==2 ||
        !/^verifying:[0-9a-f]{64}$/.test(edge.result.visited[0]!) || edge.result.visited[0]!==edge.result.visited[1])) return false;
    const job='GET getOperation 202  ',record='GET getAppHandover 200  ';
    const expected=[...(edge.action.label==='Create setup pull request'?[]:['GET getOperation 404  ']),
      'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',
      ...(handover?[job,record,job,job,record,job,job,record]:[job,job,job])];
    for(const side of ['web','design'] as const) {
      const row=edge.result[side];
      const trace=edge.contracts[side].filter(v=>!v.startsWith('GET ') || /^GET (getOperation|getAppHandover) /.test(v));
      if (!('requests' in row) || !isDeepStrictEqual(row.requests,handover?[303,200,200,200]:[303,200,200]) ||
          !isDeepStrictEqual(trace,expected)) return false;
    }
  }
  if (edge.action.destination==='dashboard-changes-remove-studio-sandbox-3e07d9b6' && edge.action.kind==='submit') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const row=edge.result[side];
      if (!('requests' in row) || !isDeepStrictEqual(row.requests,[303,200]) ||
          !isDeepStrictEqual(edge.contracts[side].filter(v=>!v.startsWith('GET ')),
            ['POST planSpokeChange 201 action,checkpointIds,spokeId '])) return false;
    }
  }
  if (edge.action.destination==='studio-sandbox-removed-team-overview') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      if (trace.some(v=>!v.startsWith('GET ')) ||
          !isDeepStrictEqual(trace.filter(v=>/^GET (getOperation|getSpoke|listSpokes|getMail) /.test(v)),
            ['GET getOperation 202  ','GET getSpoke 200  ','GET getMail 403  ','GET listSpokes 200  ','GET getMail 403  '])) return false;
    }
  }
  if (edge.action.watchRemoval) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof || proof.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      if (!removalReads(edge.contracts[side])) return false;
    }
  }
  if (edge.action.removalStep) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof || proof.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const row=edge.result[side];
      if (edge.contracts[side].some(v=>!v.startsWith('GET ')) || !('state' in row) ||
          row.state!==edge.action.removalStep || row.status!=='reached') return false;
    }
  }
  if (edge.action.removalScope) {
    const workspace=edge.action.removalScope==='workspace';
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    const expected=[...(workspace?['GET getOperation 404  ']:[]),
      'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',
      ...Array(workspace?3:7).fill('GET getOperation 202  ')];
    for(const side of ['web','design'] as const) {
      const row=edge.result[side];
      const trace=edge.contracts[side].filter(v=>!v.startsWith('GET ') || v.startsWith('GET getOperation '));
      if (!('requests' in row) || !isDeepStrictEqual(row.requests,workspace?[303,200,200]:[303,200,200,200,200]) ||
          !isDeepStrictEqual(trace,expected) || row.heading!==edge.action.expectedHeading) return false;
    }
  }
  if (edge.action.checkpointStep) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    const request=edge.action.checkpointStep==='request';
    const job='GET getOperation 202  ',environment='GET getEnvironment 200  ';
    // Verification reads the pending document, its scheduled status and the updated document.
    const expected=request?[environment,environment,'POST requestCheckpoint 202 dataScopes ',job]:
      [job,job,job,environment,'GET listRestorePoints 200  ','GET getBackupStatus 200  '];
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const reads=edge.contracts[side].filter(v=>!v.startsWith('GET ') ||
        /^GET (getOperation|getEnvironment|listRestorePoints|getBackupStatus) /.test(v));
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,request?[303,200]:[200]) ||
          !isDeepStrictEqual(reads,expected)) return false;
    }
  }
  if (edge.action.destination==='proposals-guided-custom-domains-4fb34af6' && edge.action.kind==='submit') {
    if (!edge.action.authenticatedPublic || !edge.contracts || !edge.result?.passed) return false;
    for(const side of ['web','design'] as const) {
      const result=edge.result[side];
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,[303,200]) ||
          !isDeepStrictEqual(edge.contracts[side].filter(v=>!v.startsWith('GET ') || v.includes('Proposal')),
            ['POST createTeam 201 displayName,slug ','GET getProposal 200  ','GET listProposalRevisions 200  '])) return false;
    }
  }
  if (edge.action.authenticatedPublic) {
    const proof=edge.result && 'publicEvidence' in edge.result && edge.result.publicEvidence;
    const pin=publicBodies[edge.action.destination];
    if (!pin || !proof || proof.entry!==pin.entry || !isDeepStrictEqual(proof.bodies,[pin.body,pin.body]) ||
        proof.hashes.length!==2 || !proof.hashes.every(hash=>/^[a-f0-9]{64}$/.test(hash)) || proof.hashes[0]!==proof.hashes[1]) return false;
  }
  if (edge.action.revokeMembership) {
    if (!edge.action.authenticatedPublic || !edge.contracts) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (!isDeepStrictEqual(trace.filter(line=>line.includes('resolveTeam') || !line.startsWith('GET ')),
          ['GET resolveTeam 404  '])) return false;
    }
  }
  if (edge.action.returnAfterRedeploy) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    const list=catalog.screens[edge.action.destination]?.url;
    if (!list || !edge.contracts || !proof || proof.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        !edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,['/dashboard/changes/redeploy-studio-web-staging?'+new URLSearchParams({from:list}),list]))
      return false;
    const read='GET listDeployments 200  appId,environment,limit';
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ') || line.startsWith('GET listDeployments ')),
          [read,'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',read])) return false;
    }
  }
  if (['managed-app-provider-review','managed-app-provider-ready'].includes(edge.action.destination)) {
    const review=edge.action.destination==='managed-app-provider-review';
    if (!edge.contracts || !edge.result || !edge.result.passed) return false;
    if (review && (!('visited' in edge.result) || !isDeepStrictEqual(edge.result.visited,
      ['/dashboard/teams/product-engineering/apps/treedx/environments/production/configuration?setup=services']))) return false;
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const result=edge.result[side];
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,review?[303,200]:[303,200,200,200,200]) ||
          result.heading!==(review?'Review production deployment':'Deployment verified')) return false;
      if (review) {
        if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[
          'PUT setHostingMappings 200 connectionId,definitionDigest,services ',
          'PUT setHostingMappings 200 connectionId,definitionDigest,dependencies,services ',
          'POST planEnvironmentChange 201 action ',
        ]) || !trace.slice(trace.indexOf('POST planEnvironmentChange 201 action ')+1).includes('GET getPlan 200  ')) return false;
      } else if (edge.action.observeThrough!=='succeeded' ||
          trace.slice(trace.indexOf('POST applyPlan 202 approvalId,digest ')+1)
            .filter(line=>line==='GET getOperation 202  ').length!==7) return false;
    }
  }
  if (edge.action.destination==='managed-app-storage-wait') {
    if (!edge.contracts || !edge.result || !edge.result.passed) return false;
    const request='POST requestBinding 201 contractVersion,serviceId ';
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const result=edge.result[side];
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,[200,200]) ||
          result.heading!=='Dependencies' ||
          !isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[request]) ||
          !trace.slice(trace.indexOf(request)+1).includes('GET listBindings 200  limit')) return false;
    }
  }
  const stop=edge.action.control?.name==='Stop workloads and keep data';
  const rotate=edge.action.control?.name==='Create replacement key';
  const order=edge.action.control?.record==='purchase';
  if (edge.action.destination==='priority-credits-feedback-pf-1047-credit-review-team-credits-draft-confirmed-7d001fe5') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!proof || !edge.result?.passed || !edge.contracts || proof.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for(const side of ['web','design'] as const) {
      const result=edge.result[side];
      const trace=edge.contracts[side].filter(v=>!v.startsWith('GET ') || v.includes('FeedbackCredit'));
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,[200]) ||
          !isDeepStrictEqual(trace,['GET getFeedbackCreditReview 200  ','POST approveFeedbackCredit 200 reviewDigest,teamId ']))
        return false;
    }
  }
  if (edge.action.destination==='field-notes-optional-vault-saved' ||
      edge.action.destination.endsWith('-applied-plan-4eb21110') && edge.action.label==='Cancel') {
    const save=edge.action.label==='Save secret';
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!proof || !edge.result?.passed || !edge.contracts ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const config='GET getConfiguration 200  ';
      const calls=edge.contracts[side].filter(v=>!v.startsWith('GET ') || v.includes('getConfiguration') || v.includes('getVault'));
      if (!('arrivalAnchor' in result && result.arrivalAnchor==='#environment-secrets') ||
          !isDeepStrictEqual(result.requests,save?[303,200]:[200]) ||
          !isDeepStrictEqual(calls,[config,'GET getVault 200  ',...(save?[config,'PUT placeSecret 204 value ']:[]),config])) return false;
    }
  }
  if (catalog.screens[edge.action.destination]?.scenario==='app-invite') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        edge.action.control?.name!=='Invite app user' || edge.action.control.role!=='link') return false;
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const reads=[...(side==='web'?['GET getSession 200  ']:[]),'GET resolveTeam 200  ','GET listTeams 200  limit',
        'GET resolveApp 200  ','GET getHostingMappings 200  ','GET getAppDeploymentDefinition 200  ',
        'GET getAppComposeSource 200  ','GET listConnections 200  integrationId','GET listConnections 200  integrationId',
        'GET getEnvironment 200  ','GET getConfiguration 200  ','GET getAppAccess 200  ','GET listAppAccessGrants 200  ',
        'GET getAppRecoveryDelegation 200  ','GET getProfile 200  ','GET getInstallation 200  ','GET getMail 403  '];
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,[200]) ||
          !isDeepStrictEqual(edge.contracts[side],[...reads,...reads])) return false;
    }
  }
  const invite=catalog.screens[edge.action.destination]?.scenario==='app-invited';
  if (stop || rotate || order || invite) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.contracts || !edge.result || !edge.result.passed ||
        (!invite && (!proof || !isDeepStrictEqual(proof.matches,[edge.action.destination]))) ||
        (rotate && (!proof || proof.beforeHashes?.length!==2))) return false;
    const writes=stop?['POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ']:
      rotate?['POST issueRegistryKey 200 access,expiresAt,repository ']:
      invite?['POST inviteAppUser 201 address,role ']:[];
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      const trace=edge.contracts[side];
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,stop?[303,200,200,200,200,200]:invite?[303,200]:[200]) ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ')),writes)) return false;
      const after=trace.slice(trace.indexOf(writes.at(-1)!)+1);
      if (stop && (after.filter(t=>t==='GET getOperation 202  ').length!==7 || !after.includes('GET getEnvironment 200  '))) return false;
      if (order && !isDeepStrictEqual(trace.filter(t=>/^GET (listOrders|getOrder) /.test(t)),['GET listOrders 200  ','GET getOrder 200  '])) return false;
      if (invite && !after.includes('GET listAppAccessGrants 200  ')) return false;
    }
  }
  if (edge.action.control?.name==='Review identity replacement') {
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!result || !edge.contracts || !proof || proof.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    const read='GET listBindings 200  limit';
    const plan='GET getPlan 200  ';
    const status='GET getOperation 202  ';
    for(const side of ['web','design'] as const) {
      const lane=result[side];
      if (!('requests' in lane) || !('methods' in lane) ||
          !isDeepStrictEqual(lane.requests,[303,200,303,200,200,200,200,200,200]) ||
          !isDeepStrictEqual(lane.methods,['POST','GET','POST','GET','GET','GET','GET','GET','GET']) ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || [read,plan,status].includes(t)),[
            read,read,read,read,'POST planBindingChange 201 action,bindingId,replacementServiceId ',plan,plan,
            'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',
            status,plan,status,status,plan,status,status,plan,status,status,plan,read,read,read,read,
          ])) return false;
    }
  }
  if (edge.action.control?.name==='Review and connect') {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!proof || proof.beforeHashes?.length!==2 || !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        !edge.result || !edge.contracts) return false;
    const read='GET listBindings 200  limit';
    const plan='GET getPlan 200  ';
    const status='GET getOperation 202  ';
    const activity='GET listActivity 200  limit';
    for (const side of ['web','design'] as const) {
      const trace=edge.contracts[side];
      const result=edge.result[side];
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,[303,200,303,200,200,200,200,200]) ||
          !isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ') || [read,plan,status,activity].includes(t)),[
            read,read,read,read,'POST planBindingChange 201 action,bindingId,serviceId ',plan,plan,
            'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',
            status,plan,status,status,plan,status,status,plan,status,status,plan,activity,read,read,activity,
          ])) return false;
    }
  }
  const offer=edge.action.destination==='fractal-saved-release-draft' || edge.action.destination==='fractal-saved-service-draft';
  const invoice=edge.action.destination==='fractal-development-november-refund' || edge.action.destination==='fractal-development-january-unpaid';
  if (offer || invoice) {
    const id=edge.action.destination;
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit ||
        !isDeepStrictEqual(result.destinationAudit.matches,[id])) return false;
    for(const key of ['web','design'] as const) {
      const side=result[key];
      if (!('methods' in side) || side.path!==catalog.screens[id]?.url ||
          !isDeepStrictEqual(side.methods,offer?['POST','GET']:['GET']) ||
          !isDeepStrictEqual(side.requests,offer?[303,200]:[200])) return false;
      const writes=edge.contracts[key].filter(row=>!row.startsWith('GET '));
      if (offer) {
        const service=id==='fractal-saved-service-draft';
        if (!('draftListing' in side) || side.draftListing!==(service?'workbench':'field-notes') ||
            side.arrivalAnchor!=='#offer-draft-2' ||
            !isDeepStrictEqual(writes,['POST draftOffer 201 benefit,interval,kind,listingId,price,'+
              (service?'serviceDelivery':'releaseId')+',terms '])) return false;
      } else if (writes.length || !('billingCycle' in side) ||
          side.billingCycle!==(id==='fractal-development-january-unpaid'?'january-2027':'november-2026')) return false;
    }
  }
  if (edge.action.label==='Configure hosting' && edge.action.control?.name==='Configure staging') {
    const id=edge.action.destination;
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[id])) return false;
    for (const key of ['web','design'] as const) {
      const side=result[key];
      const trace=edge.contracts[key];
      if (!('inspected' in side) || side.inspected!==(id==='workbench-hosting-from-file'?'inspect-file':'inspect') ||
          side.path!==catalog.screens[id]?.url || !isDeepStrictEqual(side.methods,['GET']) ||
          !isDeepStrictEqual(side.requests,[200]) || trace.some(line=>!line.startsWith('GET ')) ||
          !trace.includes('GET getHostingMappings 200  ') || !trace.includes('GET getConfiguration 200  ') ||
          trace.filter(line=>line==='GET getAppComposeSource 200  ').length!==2) return false;
    }
  }
  if (edge.action.label==='Configure hosting' && edge.action.control?.name==='Choose hosting') {
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit ||
        !starterArrival(edge.action.destination,result.destinationAudit.matches) ||
        !('visited' in result) || !['app-prepared','app-staging'].some(s=>isDeepStrictEqual(result.visited,
          ['starter:'+s,'created:production','editor:staging']))) return false;
    for (const key of ['web','design'] as const) {
      const side=result[key];
      if (!('starter' in side) || side.starter!=='product-engineering-studio-web' ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,['POST','GET']) || !isDeepStrictEqual(side.requests,[303,200]) ||
          !starterTrace(edge.contracts[key])) return false;
    }
  }
  if (edge.action.destination==='publishing-tagged-compose-blocked') {
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit || !('visited' in result) ||
        !isDeepStrictEqual(result.destinationAudit.matches,['publishing-tagged-compose','publishing-tagged-compose-blocked']) ||
        !result.visited) return false;
    const proof=result.visited.slice(-3);
    if (!isDeepStrictEqual(result.visited.slice(0,-3),edge.action.registryRefusal?['treedx:pull-refused']:[]) ||
        proof.length!==3 || proof[0]!=='draftRelease:422' || !/^[a-f0-9]{64}$/.test(proof[1]!) ||
        proof[1]!==proof[2] || result.destinationAudit.hashes.includes(proof[1]!)) return false;
    for (const key of ['web','design'] as const) {
      const side=result[key];
      if (!('registryBlocker' in side) || side.registryBlocker!=='The pinned image could not be pulled from the public registry.' ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,['POST','GET']) || !isDeepStrictEqual(side.requests,[200,200]) ||
          !isDeepStrictEqual(edge.contracts[key].filter(line=>!line.startsWith('GET ')),
            ['POST draftRelease 422 delivery,listingId,taggedCompose,visibility '])) return false;
    }
  }
  if (edge.action.scheduledReview==='cancel') {
    if (!edge.contracts || !isDeepStrictEqual(edge.result?.destinationAudit?.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=edge.result?.[side];
      if (!trip || !('methods' in trip) || trip.methods?.join()!=='GET' || trip.requests?.join()!=='200' ||
          trip.path!==catalog.screens[edge.action.destination]?.url ||
          edge.contracts[side].some(op=>!op.startsWith('GET '))) return false;
    }
  }
  if (edge.action.quantityReturn) {
    const result=edge.result;
    if (!result?.destinationAudit || !edge.contracts ||
        !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('methods' in trip) || trip.methods?.join()!=='GET' || trip.requests?.join()!=='200' ||
          edge.contracts[side].some(t=>!t.startsWith('GET '))) return false;
    }
  }
  if (edge.action.quantityReview || edge.action.resumeSubscription || edge.action.scheduledReview==='plan') {
    const result=edge.result;
    const write='POST planSubscription 201 action,effectiveAt,expectedPrice,expectedRevision,offerId,offerRevision,paidCreditQuantity ';
    if (!result?.destinationAudit || !edge.contracts) return false;
    const pending=edge.action.scheduledReview==='plan';
    const roundTrip=pending || edge.action.destination==='fractal-credit-review-50';
    if (roundTrip) {
      const audit=result.destinationAudit;
      const source='visited' in result && result.visited?.[0];
      if (!source || (source==='dashboard-teams-fractalsynapse-development-scheduled-16ac5fdd')!==pending ||
          !catalog.screens[source]?.actions?.some(a=>isDeepStrictEqual(a,edge.action)) ||
          !isDeepStrictEqual(audit.matches,['fractal-credit-review-50','fractal-pending-renewal']) ||
          !isDeepStrictEqual(result.visited,[source,edge.action.destination,'/dashboard/teams/fractalsynapse/development',source]) ||
          audit.beforeHashes?.length!==2 || audit.beforeHashes[0]!==audit.beforeHashes[1] ||
          audit.hashes.length!==2 || audit.hashes[0]!==audit.hashes[1]) return false;
    } else if (!isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('methods' in trip) || !isDeepStrictEqual(trip.methods,roundTrip?['POST','GET','GET']:['POST','GET']) ||
          !isDeepStrictEqual(trip.requests,roundTrip?[303,200,200]:[303,200]) || trip.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || /^GET (getPlan|getOperation) /.test(t)),
            [write,'GET getPlan 200  ','GET getOperation 404  '])) return false;
    }
  }
  if (edge.action.monthlyCredits) {
    const result=edge.result;
    if (!result || !edge.contracts || !('destinationAudit' in result) ||
        !isDeepStrictEqual(result.destinationAudit?.matches,[edge.action.destination])) return false;
    const quote='GET quoteOffer 200  paidCreditQuantity';
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('requests' in trip) || !isDeepStrictEqual(trip.requests,[200]) ||
          !('methods' in trip) || !isDeepStrictEqual(trip.methods,['GET']) ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t===quote),edge.action.previousDestination && edge.action.monthlyCredits===50?[quote]:[quote,quote])) return false;
    }
  }
  if (edge.action.cancelLaunchGrant) {
    const result=edge.result;
    const proof=result?.destinationAudit;
    if (!edge.contracts || !result || !proof || !isDeepStrictEqual(proof.matches,expiredLaunchViews) ||
        edge.action.destination!==expiredLaunchViews[1] || !('visited' in result) ||
        !isDeepStrictEqual(result.visited,[expiredLaunchViews[0],'railway:cancelled:expired']) ||
        proof.hashes.length!==2 || !proof.hashes[0] || proof.hashes[0]!==proof.hashes[1] ||
        !isDeepStrictEqual(proof.hashes,proof.beforeHashes)) return false;
    const read='GET listConnections 200  integrationId,limit';
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('consent' in trip) || trip.consent!=='cancelled' || trip.path!==studioMail['launch-connect'].path ||
          !isDeepStrictEqual(trip.requests,[303,200,303,200]) || !isDeepStrictEqual(trip.methods,['POST','GET','POST','GET']) ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t===read),
            [read,read,'POST beginConnection 200 continuation,integrationId,label ',read])) return false;
    }
  }
  if (edge.action.launchConsent) {
    const result=edge.result;
    const proof=result && 'destinationAudit' in result && result.destinationAudit;
    if (!edge.contracts || !result || !proof || proof.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination]) ||
        !('visited' in result) || result.visited?.length!==2 ||
        !['launch-grant','launch-connect'].includes(catalog.screens[result.visited[0]!]?.scenario!) ||
        result.visited[1]!=='railway:authorized:readback') return false;
    const read='GET listConnections 200  integrationId,limit';
    for (const side of ['web','design'] as const) {
      const trip=result[side];
      if (!('requests' in trip) || !isDeepStrictEqual(trip.requests,[303,200,303,200]) ||
          !('methods' in trip) || !isDeepStrictEqual(trip.methods,['POST','GET','POST','GET']) ||
          !isDeepStrictEqual(edge.contracts[side].filter(t=>!t.startsWith('GET ') || t===read),
            [read,read,'POST beginConnection 200 continuation,integrationId,label ',read])) return false;
    }
  }
  if (edge.action.dnsProbe) {
    const result=edge.result;
    const proof=result && 'destinationAudit' in result && result.destinationAudit;
    if (!edge.contracts || !result || !proof || proof.beforeHashes?.length!==2 ||
        !('visited' in result) || result.visited?.length!==2 ||
        result.visited[1]!=='dns:'+edge.action.dnsProbe+':readback' ||
        !domainMatches(edge.action.destination,proof.matches)) return false;
    const workspace=catalog.screens[edge.action.destination]?.page==='spoke-domains';
    for (const trace of [edge.contracts.web,edge.contracts.design])
      if (!domainTrace(workspace,trace)) return false;
  }
  if (edge.action.enrollmentStep) {
    if (!edge.contracts || !edge.result || !edge.result.passed) return false;
    const read='GET getConnection 200  ';
    const submit='POST reauthorizeConnection 200 continuation ';
    for (const side of ['web','design'] as const) {
      const result=edge.result[side];
      if (!('requests' in result) || !isDeepStrictEqual(result.requests,[303,200]) ||
          !isDeepStrictEqual(edge.contracts[side].filter(line=>line===read || !line.startsWith('GET ')),
            [read,read,submit,read])) return false;
    }
  }
  if (edge.action.diskHold) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!proof || proof.beforeHashes?.length!==2 || !edge.contracts ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    const write=edge.action.diskHold==='shared'?'POST retryOperation 202  ':
      'POST confirmRailwayAppProjectRemoval 202 projectName ';
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[write]) ||
          !trace.slice(trace.indexOf(write)+1).includes('GET getOperation 202  ')) return false;
    }
  }
  if (edge.action.restartReplacement) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.result?.passed || !edge.contracts || !proof || proof.beforeHashes?.length!==2 ||
        !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
    for (const side of ['web','design'] as const) {
      const row=edge.result[side];
      const writes=edge.contracts[side].filter(v=>!v.startsWith('GET '));
      if (!('requests' in row) || !isDeepStrictEqual(row.requests,[200,200]) ||
          writes.length!==1 || writes[0]!=='POST prepareRailwayWorkspaceTokenReview 409 action,encryptedHandoff ') return false;
    }
  }
  if (edge.action.destination==='dashboard-teams-workspace-connections-railway-token-discovery-confirm-122a879a') {
    const result=edge.result;
    if (!edge.contracts || !result?.destinationAudit || !isDeepStrictEqual(result.destinationAudit.matches,[edge.action.destination]) ||
        !('visited' in result) || !isDeepStrictEqual(result.visited,['railway-token-review:pending'])) return false;
    for (const key of ['web','design'] as const) {
      const side=result[key];
      if (!('tokenReview' in side) || side.tokenReview!=='connect' ||
          side.path!==catalog.screens[edge.action.destination]?.url ||
          !isDeepStrictEqual(side.methods,['POST']) || !isDeepStrictEqual(side.requests,[200]) ||
          !isDeepStrictEqual(edge.contracts[key].filter(line=>!line.startsWith('GET ')),
            ['POST prepareRailwayWorkspaceTokenReview 201 action,encryptedHandoff '])) return false;
    }
  }
  if (edge.action.reviewRailway) {
    const proof=edge.result && 'destinationAudit' in edge.result && edge.result.destinationAudit;
    if (!edge.contracts || !proof || proof.matches.length!==2 || !edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,['railway-token-review:'+edge.action.reviewRailway]) ||
        !isDeepStrictEqual(proof.matches.filter(key=>catalog.screens[key]?.railwayReceipt===edge.action.reviewRailway),
          [edge.action.destination])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design])
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[
        'POST prepareRailwayWorkspaceTokenReview 201 action,encryptedHandoff ',
        'POST decideRailwayWorkspaceTokenReview 200 decision,digest ',
      ])) return false;
  }
  if (edge.action.observeThrough && edge.action.destination.startsWith('managed-app-')) {
    const {destination,watchDeployment,control}=edge.action;
    if (!edge.contracts || !edge.result) return false;
    const writes=watchDeployment?[]:control?.name==='Retry cold redeploy'
      ? ['POST retryOperation 202  ']
      : ['POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest '];
    for (const trace of [edge.contracts.web,edge.contracts.design])
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),writes)) return false;
    if (edge.action.observeThrough==='failed' && (!('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,['provider:credential-check-failed']))) return false;
    if (watchDeployment || destination==='managed-app-progress' || destination.startsWith('managed-app-rotation-')) {
      const proof='destinationAudit' in edge.result && edge.result.destinationAudit;
      if (!proof || !isDeepStrictEqual(proof.matches,[destination]) ||
          ((watchDeployment || control?.name==='Retry cold redeploy') && proof.beforeHashes?.length!==2)) return false;
    }
  }
  if (edge.action.reviewObservation) {
    if (!edge.contracts || !edge.result || !('destinationAudit' in edge.result) ||
        !edge.result.destinationAudit?.beforeHashes || !isDeepStrictEqual(edge.result.destinationAudit.matches,[edge.action.destination])) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design])
      if (trace.some(line=>!line.startsWith('GET ')) || trace.filter(line=>line.startsWith('GET getPlan 200 ')).length<2) return false;
  }
  if (edge.action.teamBallot) {
    const save=edge.action.teamBallot==='save';
    const via=['dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-3749e2d8'];
    if(save)via.push('team-ballot-readback');
    if (!edge.result || !('visited' in edge.result) || !isDeepStrictEqual(edge.result.visited,via) || !edge.contracts) return false;
    for (const trace of [edge.contracts.web,edge.contracts.design]) {
      const writes=trace.filter(line=>!line.startsWith('GET '));
      if (!isDeepStrictEqual(writes,save?['PUT setTeamBallot 200 allocations,periodId,shortlistChanges ']:[])) return false;
      if (trace.slice(save?trace.indexOf(writes[0]!)+1:0).filter(line=>line.startsWith('GET getTeamBallot 200 ')).length<2) return false;
    }
  }
  if (edge.action.vaultStep) {
    const step=edge.action.vaultStep;
    if (!edge.contracts || !edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,['/dashboard/setup','setup:'+step])) return false;
    for(const trace of [edge.contracts.web,edge.contracts.design]){
      const write='POST runVaultRecovery 202 action,encryptedHandoff ';
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[write])) return false;
      const downloads=trace.filter(line=>line.startsWith('GET downloadVaultRecovery 200 '));
      if (downloads.length!==(step==='initialize'?0:1) ||
          (downloads.length && trace.indexOf(downloads[0]!)>trace.indexOf(write))) return false;
      const reads=trace.slice(trace.indexOf(write)+1);
      if (!reads.some(line=>line.startsWith('GET getOperation 202 ')) ||
          !reads.some(line=>line.startsWith('GET getSetup 200 ')) ||
          !reads.some(line=>line.startsWith(step==='initialize'?'GET getVault 200 ':'GET getRegistry 200 '))) return false;
    }
  }
  if (edge.action.verifyRelay) {
    if (!edge.contracts || !edge.result || !('visited' in edge.result) ||
        !isDeepStrictEqual(edge.result.visited,['/dashboard/setup','setup:relay'])) return false;
    for(const trace of [edge.contracts.web,edge.contracts.design]){
      const write='PUT verifyMail 202 from,host,password,port,transport,username ';
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[write])) return false;
      const reads=trace.slice(trace.indexOf(write)+1);
      if (!reads.some(line=>line.startsWith('GET getOperation 202 ')) ||
          !reads.some(line=>line.startsWith('GET getVault 200 '))) return false;
    }
  }
  if (edge.action.setupChoice) {
    const choice=edge.action.setupChoice;
    if (choice==='outage' && (!edge.result?.destinationAudit?.beforeHashes ||
        !isDeepStrictEqual(edge.result.destinationAudit.matches,[edge.action.destination]) ||
        !('visited' in edge.result) || !isDeepStrictEqual(edge.result.visited,['/dashboard/setup','setup:outage']))) return false;
    const writes=['PUT setSetupChoice 200 marketplace,registry '];
    if (choice!=='defer') writes.push('POST enrollMarketplace 202 enable,hubTeamId ');
    if (!edge.contracts || !edge.result || !('visited' in edge.result) ||
        edge.result.visited?.at(-1)!=='setup:'+choice) return false;
    for(const trace of [edge.contracts.web,edge.contracts.design]) {
      if (!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),writes)) return false;
      const reads=trace.slice(trace.indexOf(writes.at(-1)!)+1);
      if (!reads.some(line=>line.startsWith('GET getSetup 200 ')) ||
          !reads.some(line=>line.startsWith('GET getMarketplaceConnection 200 ')) ||
          !reads.some(line=>line.startsWith('GET getRegistry 200 ')) ||
          (choice!=='defer' && !reads.some(line=>line.startsWith('GET getOperation 202 ')))) return false;
    }
  }
  if (edge.action.ownerEntry) {
    if (!edge.contracts) return false;
    const setupReads=['GET getSetup 200  ','GET getMail 200  ','GET getProfile 200  '];
    if (!isDeepStrictEqual(edge.contracts.web,['GET getSession 200  ',...setupReads]) ||
        !isDeepStrictEqual(edge.contracts.design,setupReads)) return false;
  }
  if (edge.action.replaceRelay) {
    const {result,contracts}=edge;
    if (!contracts || !result || !('relayEvidence' in result) || !result.relayEvidence ||
        result.relayEvidence.hash!==mailReturns[edge.action.destination] || !('visited' in result) ||
        result.visited?.length!==3 || result.visited[0]!=='dashboard-administration-mail-edit-480634fd' ||
        !/^[a-f0-9]{64}$/.test(result.visited[1]!) || result.visited[2]!=='/dashboard/operations/verify-mail-1?from=administration') return false;
    for (const lane of ['web','design'] as const) {
      const side=result[lane];
      if (!('methods' in side) || !isDeepStrictEqual(side.methods,['POST','GET','GET']) ||
          side.path!=='/dashboard/administration' || !isDeepStrictEqual(side.requests,[303,200,200]) ||
          !isDeepStrictEqual(contracts[lane].filter(t=>!t.startsWith('GET ') || t.startsWith('GET getOperation ')),
            ['PUT verifyMail 202 from,host,password,port,transport,username ','GET getOperation 202  '])) return false;
    }
  }
  if (edge.action.replaceRelay || edge.action.publisherMail==='issuer' || edge.action.studioMail==='checked' || edge.action.ownerEntry || edge.action.inspectRelay || edge.action.ownerObservation && observationDetails(edge.action.ownerObservation).protectedRelay) {
    const proof=edge.result && 'relayEvidence' in edge.result && edge.result.relayEvidence;
    if (edge.action.localJourney==='administration') {
      const pin=mailReturns[edge.action.destination];
      if (!proof || !proof.delta || (pin ? proof.hash!==pin || !activeAdministration(proof.delta) : proof.delta.length!==0))
        return false;
    }
    if (!proof || proof.raw?.length!==2 || proof.typed?.length!==1 || proof.isolated?.length!==0 ||
        proof.raw[0]?.field!=='aria' || proof.raw[0].path!=='document' ||
        !isDeepStrictEqual(proof.typed[0],proof.raw[1]) || proof.raw[1]?.field!=='controls' ||
        proof.raw[1].web!=='type=password name=password required=' ||
        proof.raw[1].design!=='type=password name=password readonly= required=' ||
        !/^[a-f0-9]{64}$/.test(proof.hash) || !isDeepStrictEqual(proof.matches,[edge.action.destination])) return false;
  }
  return (
    edge.errors.length === 0 &&
    edge.result?.passed === true &&
    edge.result.differences === 0 &&
    edge.result.web.status === 'reached' &&
    edge.result.design.status === 'reached'
  );
}

export function diagnosis(e: Edge) {
  const { web, design } = e.result ?? {};
  const options = web?.candidates?.filter((name) => name && design?.candidates?.includes(name)) ?? [];
  return accepted(e)
    ? 'confirmed'
    : e.errors.length
      ? 'browser or fixture failure'
      : !web || !design
        ? 'missing evidence'
        : web.status !== design.status
          ? 'different outcomes'
          : web.status === 'missing control' && options.length
            ? 'missing name, matching address on both sides'
            : web.status === 'reached'
              ? e.result?.differences===0 ? 'invalid action evidence' : 'different rendered results'
              : web.status;
}

// Independent edge proofs form a graph, not a continuous authenticated
// session. Never attribute a direct preview or an unrelated workflow to it.
export function reachable(entry: string, members: string[], next: (id: string) => string[]) {
  const allowed = new Set(members);
  const visited = new Set([entry]);
  for (const id of visited) for (const target of next(id)) if (allowed.has(target)) visited.add(target);
  return members.filter((id) => !visited.has(id));
}

export function readiness(output: string, a: Audit) {
  const write = (name: string, data: unknown) =>
    writeFileSync(join(output, name + '.json'), JSON.stringify(data, null, 2) + '\n');
  const read = (file: string) => JSON.parse(readFileSync(join(output, file + '.json'), 'utf8'));
  const components: ComponentMatrix = {};
  const candidate: Baseline = {};
  const findings = a.findings.map((f) => ({
    ...f,
    category:
      f.rule === 'route.no-entry' && !a.screens.some((s) => s.probe && s.web === f.file)
        ? 'unclassified'
        : classify(f),
  }));
  const missing: string[] = [];
  const responsive = new Map<string, Set<string>>(),
    accessibility = new Map<string, Set<string>>();
  const states = new Map<string, Set<string>>();
  const mark = (map: Map<string, Set<string>>, key: string, id: string) => {
    const ids = map.get(key) ?? new Set<string>();
    ids.add(id);
    map.set(key, ids);
  };
  const inventory = (map: Map<string, Set<string>>) =>
    Object.fromEntries([...map].map(([k, set]) => [k, [...set]]));
  const screens: Record<
    string,
    { actions: Edge[]; passed: number; contracts: Capture['contracts']; proposed: boolean; issues: number }
  > = {};
  let passed = 0,
    actions = 0;
  for (const [id, screen] of Object.entries(catalog.screens)) {
    const capture: Capture = read('screens/' + id);
    if (!Array.isArray(capture.contracts?.design) || !Array.isArray(capture.contracts?.web))
      missing.push(id + '/contracts');
    const edges: Edge[] = read('actions/' + id);
    if (
      !isDeepStrictEqual(
        edges.map((e) => e.action),
        screen.actions,
      )
    )
      throw Error('Changed transition inventory ' + id);
    const covered = edges.filter(accepted).length;
    passed += covered;
    actions += edges.length;
    let issues = 0;
    for (const width of [1440, 768, 360])
      for (const theme of ['light', 'dark']) {
        const key = id + '/' + width + '/' + theme;
        const cells = capture.results.filter(
          (v) => v.state === 'entry' && v.width === width && v.theme === theme,
        );
        const audit = cells[0]?.audit;
        if (
          cells.length !== 1 ||
          !audit ||
          ![audit.pixels, audit.semantics].every((v) => /^[a-f0-9]{64}$/.test(v))
        ) {
          missing.push(key);
          continue;
        }
        components[key] = componentCell(audit);
        candidate[key] = { pixels: audit.pixels, semantics: audit.semantics };
        for (const side of ['design', 'web'] as const) {
          const data = audit[side];
          for (const problem of data.problems) {
            mark(problem.startsWith('access:') ? accessibility : responsive, problem, key + '/' + side);
            issues++;
          }
          for (const state of Object.keys(data.controls)) mark(states, side + '/' + state, id);
        }
      }
    screens[id] = {
      actions: edges,
      passed: covered,
      contracts: capture.contracts,
      proposed: !!screen.proposed || screen.state === 'proposed',
      issues,
    };
  }
  const workflows = Object.fromEntries(
    Object.entries(catalog.workflows).map(([id, w]) => {
      const edges = w.screens.flatMap((key) => screens[key]!.actions);
      const pending = w.screens.filter((key) => screens[key]!.actions.some((e) => !accepted(e)));
      const unreachable = reachable(w.entry, w.screens, (key) =>
        screens[key]!.actions.filter(accepted).map((e) => e.action.destination),
      );
      const disconnected = reachable(w.entry, w.screens, (key) =>
        screens[key]!.actions.map((e) => e.action.destination),
      );
      const recovery = edges.filter((e) => e.action.kind === 'recovery');
      return [
        id,
        {
          screens: w.screens.length,
          actions: edges.length,
          passed: edges.filter(accepted).length,
          recovery: recovery.length,
          recovered: recovery.filter(accepted).length,
          pending,
          unreachable,
          disconnected,
        },
      ];
    }),
  );
  const approved = existsSync(reference);
  const baseline = approved ? JSON.parse(readFileSync(reference, 'utf8')) : null;
  if (approved && !/^[0-9a-f]{40}$/.test(baseline.revision)) throw Error('Invalid UI reference revision');
  const pinned = JSON.parse(readFileSync('design/ui-components.json', 'utf8')) as {
    revision: string;
    profiles: string[][];
    cells: Record<string, number>;
  };
  if (pinned.revision !== baseline?.revision)
    throw Error('Component and visual reference revisions disagree');
  const expected = Object.fromEntries(
    Object.entries(pinned.cells).map(([key, n]) => [key, pinned.profiles[n]!]),
  );
  if(approved && existsSync('design/reviews/changes/decisions.json')){
    const overlay=referenceOverlay('.');
    for(const [k,{components:states,...cell}] of Object.entries(overlay.cells)){
      baseline.cells[k]=cell;
      expected[k]=states;
    }
  }
  const componentDifferences = compareComponents(expected, components);
  const changes = baseline ? regression(baseline.cells, candidate) : null;
  const failures: Record<string, number> = {};
  for (const edge of Object.values(screens)
    .flatMap((s) => s.actions)
    .filter((e) => !accepted(e))) {
    const reason = edge.errors.length
      ? 'browser or fixture error'
      : edge.result?.differences
        ? 'outcome differs'
        : edge.result?.web.status + ' / ' + edge.result?.design.status;
    failures[reason] = (failures[reason] ?? 0) + 1;
  }
  const unknown = findings.filter((f) => f.category === 'unclassified');
  const diagnoses: Record<string, number> = {};
  const csv = [
    [
      'Screen',
      'Workflows',
      'Kind',
      'Label',
      'Expected screen',
      'Diagnosis',
      'Web',
      'Design',
      'Web target alternatives',
      'Design target alternatives',
      'Errors',
    ],
  ];
  for (const [id, s] of Object.entries(screens)) {
    const owners = Object.entries(catalog.workflows)
      .filter(([, w]) => w.screens.includes(id))
      .map(([id]) => id)
      .join(' ');
    for (const edge of s.actions) {
      const reason = diagnosis(edge);
      diagnoses[reason] = (diagnoses[reason] ?? 0) + 1;
      const { web, design } = edge.result ?? {};
      csv.push([
        id,
        owners,
        edge.action.kind,
        edge.action.label,
        edge.action.destination,
        reason,
        web?.status ?? '',
        design?.status ?? '',
        web?.candidates?.join(' | ') ?? '',
        design?.candidates?.join(' | ') ?? '',
        edge.errors.join(' | '),
      ]);
    }
  }
  writeFileSync(
    join(output, 'actions.csv'),
    csv
      .map(
        (row) =>
          row.map((value) => '"' + value.replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"').join(',') +
          '\r\n',
      )
      .join(''),
  );
  const summary = {
    screens: Object.keys(screens).length,
    workflows: Object.keys(workflows).length,
    reference: baseline?.revision ?? 'missing',
    matrix: Object.keys(candidate).length,
    missing: missing.length,
    actions,
    passed,
    unresolved: actions - passed,
    disconnectedWorkflows: Object.values(workflows).filter((w) => w.disconnected.length).length,
    workflowsFullyConnected: Object.values(workflows).filter((w) => !w.unreachable.length).length,
    workflowsWithAllActions: Object.values(workflows).filter((w) => !w.pending.length).length,
    screensWithLayoutOrAccessIssues: Object.values(screens).filter((s) => s.issues > 0).length,
    accessFindings: accessibility.size,
    layoutFindings: responsive.size,
    componentCells: Object.keys(components).length,
    changedComponentCells: Object.keys(componentDifferences).length,
    observedStates: states.size,
    unclassified: unknown.length,
    regressions: changes ? Object.keys(changes).length : 'missing approved reference',
  };
  write('candidate', candidate);
  write('readiness', {
    summary,
    failures,
    diagnoses,
    missing,
    workflows,
    screens,
    architecture: findings,
    accessibility: inventory(accessibility),
    responsive: inventory(responsive),
    states: inventory(states),
    componentDifferences,
    changes,
  });
  const rows = [
    '# Viewer readiness',
    '',
    ...Object.entries(summary).map(([key, value]) => '- ' + key + ' — ' + value),
    '',
    'See [detailed evidence](readiness.json) and [candidate fingerprints](candidate.json). A direct visit never counts as a control activation.',
    '',
    '## Action diagnoses',
    '',
    '[Action inventory](actions.csv) includes both outcomes and candidate link names. Candidates cannot establish acceptance.',
    '',
    ...Object.entries(diagnoses).map(([name, n]) => '- ' + name + ' — ' + n),
    '',
    '|Workflow|Screens|Confirmed actions|Recovery actions|Disconnected in index|Unreachable from entry|',
    '|---|---:|---:|---:|---:|---:|',
    ...Object.entries(workflows).map(
      ([id, w]) =>
        '|' +
        id +
        '|' +
        w.screens +
        '|' +
        w.passed +
        '/' +
        w.actions +
        '|' +
        w.recovered +
        '/' +
        w.recovery +
        '|' +
        w.disconnected.length +
        '|' +
        w.unreachable.length +
        '|',
    ),
    '',
    '## Unresolved transitions',
    '',
    ...Object.entries(failures).map(([kind, count]) => '- ' + kind + ' — ' + count),
    '',
  ];
  for (const [id, s] of Object.entries(screens))
    for (const e of s.actions.filter((x) => !accepted(x)))
      rows.push(
        '- [' +
          id +
          '](actions/' +
          id +
          '.json) · ' +
          e.action.label +
          ' → ' +
          e.action.destination +
          ' · ' +
          (e.errors[0] ??
            (e.result
              ? e.result.web.status +
                ' / ' +
                e.result.design.status +
                ' · differences ' +
                e.result.differences
              : 'missing proof')),
      );
  writeFileSync(join(output, 'readiness.md'), rows.join('\n') + '\n');
  console.log('Viewer readiness', summary, join(output, 'readiness.md'));
  const ok =
    !summary.changedComponentCells &&
    !missing.length &&
    passed === actions &&
    summary.workflowsFullyConnected === summary.workflows &&
    !accessibility.size &&
    !responsive.size &&
    !unknown.length &&
    changes !== null &&
    !Object.keys(changes).length;
  return { ok, summary, workflows, screens };
}
