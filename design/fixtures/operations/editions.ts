import {isDeepStrictEqual} from 'node:util';
import {journal} from '../entities/deployments.ts';
import { createHash } from 'node:crypto';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { publication } from './projections.ts';
import { recordDecision,submittedDecision } from './decisions.ts';
import { denied,missing,ok,problem } from './response.ts';

const time='2026-12-26T15:24:00Z';
const digest=(v:string)=>'sha256:'+createHash('sha256').update(v).digest('hex');
const conflict=(detail:string)=>({status:409,data:{...problem(409,detail).data,detail}});
const statuses:Record<string,Model['IntegrationSubmission']['status']>={
  approved:'published',changes:'changes_requested',challenge:'verification_pending',community:'published',official:'published',
  withdrawn:'withdrawn',pending:'in_review',
};
function submission(id:string,pkg:string,version:string,status:Model['IntegrationSubmission']['status']):Model['IntegrationSubmission'] {
  return {id,package:pkg,version,bundleDigest:digest(pkg+version),submittedAt:time,status,
    proofStatus:status==='verification_pending'?'pending':'verified',
    ...(status==='published'?{releaseId:'integration-'+id}:{}),
    ...(status==='verification_pending'?{ownerInstruction:'Confirm control of the npm package with the publisher challenge.'}:{}),
    ...(status==='changes_requested'?{reviewNote:'Remove the unused write permission and submit the next exact version.'}:{}),
    ...(status==='withdrawn'?{reviewNote:'This version was withdrawn. Existing installations retain their pin.'}:{})};
}
function receipt(id:string,teamId:string,platformTitle:string,version:string,mode:string):Model['Receipt'] {
  const repo=mode.startsWith('private')?'private.studio.example':'registry.example';
  return {id,teamId,releaseId:version,version,platformTitle,acquiredAt:time,orderId:'PF-1048',
    coverageUntil:mode==='ended'||mode==='expired'?'2026-10-01T00:00:00Z':'2027-04-01T00:00:00Z',
    pin:{kind:'release',releaseId:version,digest:digest(id),recipeDigest:digest('recipe-'+id),
      images:[{service:'web',digest:digest('web-'+id),repository:repo+'/'+id}]}};
}
function retainedCopy(item:Model['Receipt']):Model['Pin'] {
  return {...item.pin,images:(item.pin.images??[]).map(image=>({...image,repository:'registry.studio.example/'+item.id}))};
}
function starterApp(teamId:string):Model['App'] {
  return {id:teamId+'-starter-web',slug:'starter-web',displayName:'Starter Web',kind:'starter_template',
      teamId,state:'running',environments:['staging'],source:{kind:'source',sourceTag:'v0.2.0',sourceCommit:'a'.repeat(40),composeDigest:digest('source'),digest:digest('starter')}};
}

// The provider reports a pinned source project, never a publication approval.
export function receiveStarter(w:World) {
  const team='product-engineering';
  const app=starterApp(team);
  if (w.scenario!=='edition-list' || w.installation.id!=='studio' || w.installation.role!=='spoke' ||
      w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
      !w.teams.some(t=>t.id===team && t.role==='owner') || w.editions.teamId!==team ||
      !w.editions.listings.some(l=>l.id==='starter-web' && l.status==='published') ||
      w.apps.some(a=>a.id===app.id || (a.teamId===team && a.slug===app.slug)) || w.writes.size) return false;
  w.apps.push(app);
  return true;
}

export function editionsFor(scenario:string,spoke:boolean,publicList:Model['Listing'][],published:Model['Release'][],apps:Model['App'][]) {
  const mode=scenario.replace(/^edition-/,'');
  // The historical Fractal Synapse listing belongs to its publishing workspace.
  const teamId=spoke && !mode.startsWith('hub')?'product-engineering':'fractalsynapse';
  const receipts:Model['Receipt'][]=[];
  const retained=new Map<string,Model['RetainedRelease']>();
  const submissions:Model['IntegrationSubmission'][]=[];
  const listings=structuredClone(publicList);
  const releases=structuredClone(published);
  const coverage=new Map<string,Model['Coverage']>();
  if (scenario.startsWith('edition-')||scenario.startsWith('app-')) {
    receipts.push(receipt('field-021',teamId,'Field Notes','0.2.1',mode),receipt('identity-130',teamId,'Shared Identity','1.3.0',mode));
    receipts.push(receipt('workbench-040',teamId,'Workbench','0.4.0',mode));
    if (['pins','covered','update'].includes(mode)) receipts.unshift(receipt('field-022',teamId,'Field Notes','0.2.2',mode));
    if (['public-blocked','private-blocked','private','offline','public'].includes(mode)) receipts.unshift(receipt('field-023',teamId,'Field Notes','0.2.3',mode));
    for (const row of receipts) {
      const failed=mode.endsWith('-blocked');
      const ready=!failed && !['private','public','receipt'].includes(mode);
      retained.set(row.id,{id:'registry-'+row.id,receiptId:row.id,releaseId:row.releaseId,
        status:failed?'failed':ready?'verified_offline':'upstream_only',...(ready?{pin:retainedCopy(row)}:{}),
        evidence:[{source:'provider',freshness:'current',observedAt:time,result:failed?'failed':'verified',
          reference:failed?'The upstream image could not be read.':'Recipe and image digests match.'}]});
    }
    const field=listings[0]!;
    if (mode.startsWith('hub-tagged')) {
      const tagged = publication('publish-treedx-tagged', ['Git-backed storage and search for structured data.', 'Use the exact public image.']);
      listings.unshift({ ...field, ...tagged.listing, id: 'treedx', status: 'published' });
    }
    listings.push({...field,id:'shared-identity',slug:'shared-identity',title:'Shared Identity',kind:'shared_service',summary:'Sign-in shared by linked applications.'});
    if (['edit','saved','preview'].includes(mode)) {
      field.status='draft';
      if (mode==='saved') field.summary='Collect research and decisions with your team.';
      for (const release of releases.filter(r=>r.listingId===field.id)) release.status='draft';
    }
    if (mode==='unlisted'||mode==='retired') field.status=mode;
    if (mode==='source') apps.push(starterApp(teamId));
    for (const release of releases) {
      release.delivery=mode==='upstream'?'private_proxy':release.id==='0.2.1'?'hub_registry':'public_upstream';
      release.pin.images=[{service:'web',digest:digest(release.id),repository:'registry.studio.example/'+release.listingId}];
      release.changes='Keep the verified application state when reopening the workspace.';
    }
    coverage.set(teamId,{teamId,listingId:field.id,state:['expired','ended'].includes(mode)?'expired':'active',
      endsAt:receipts[0]!.coverageUntil!,initialReleaseId:'0.2.1',coveredReleaseIds:receipts.filter(r=>r.platformTitle==='Field Notes').map(r=>r.releaseId)});
    if (mode!=='package-empty') for (const [id,status] of Object.entries(statuses)) {
      submissions.push(submission(id,id==='official'?'@platfolio/github':'@northline/zone-tools','1.0.'+submissions.length,status));
    }
    if (mode==='review-official') {
      const official=submissions.find(s=>s.id==='official')!;
      official.status='in_review';
      delete official.releaseId;
    }
  }
  const historyAvailable=mode!=='review-queue';
  return {loginRequested:false,pullRefused:false,historyAvailable,invalidatedDigest:'',refreshed:false,teamId,mode,receipts,retained,submissions,listings,releases,coverage};
}
// External facts arrive independently of the reviewer's GET. Never publish by
// navigating back to the queue or consume the current reviewer's draft.
export function receiveReview(w:World,event:'official-published'|'history-synced'|'release-changed') {
  const {submissions,mode}=w.editions;
  if (w.installation.role!=='hub' || w.scenario!=='edition-'+mode) return false;
  if (event==='release-changed') {
    const pending=submissions.find(s=>s.id==='pending');
    if (mode!=='review-decision' || w.editions.refreshed || w.editions.invalidatedDigest ||
        w.session.installationId!==w.installation.id || pending?.status!=='in_review' ||
        pending.package!=='@northline/zone-tools' || pending.version!=='1.0.6' || pending.releaseId ||
        pending.proofStatus!=='verified' || pending.bundleDigest!==digest('@northline/zone-tools1.0.6')) return false;
    w.editions.invalidatedDigest=pending.bundleDigest;
    return true;
  }
  if (event==='history-synced') {
    if (mode!=='review-queue' || w.editions.historyAvailable ||
        submissions.filter(s=>s.status==='in_review').map(s=>s.id).join()!=='pending' ||
        !['changes_requested','withdrawn','published'].every(status=>submissions.some(s=>s.status===status))) return false;
    w.editions.historyAvailable=true;
    return true;
  }
  const record=submissions.find(s=>s.id==='official');
  if (event!=='official-published' || mode!=='review-official' || !record || record.status!=='in_review' ||
      record.package!=='@platfolio/github' || record.version!=='1.0.4' || record.proofStatus!=='verified' ||
      record.releaseId || record.bundleDigest!==digest('@platfolio/github1.0.4')) return false;
  record.status='published';
  record.releaseId='integration-official';
  return true;
}
const handled=new Set(['listReceipts','getReceipt','getRetainedRelease','retainRelease','acquireRelease','getCoverage',
  'listPublishingListings','createListing','getPublishingListing','updateListing','listPublishingReleases','draftRelease',
  'planPublication','planCoverage','planListingVisibility','listIntegrationSubmissions','getIntegrationSubmission','submitIntegrationPackage']);
export function editionOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>,request:Request) {
  if (['listIntegrationReviews','getIntegrationReview','decideIntegrationReview'].includes(op)) {
    if (!w.scenario.startsWith('admin-') && !w.editions.mode.startsWith('review-')||w.installation.role!=='hub') return denied;
    const {submissions,mode}=w.editions;
    if (op==='listIntegrationReviews') return ok({items:!w.editions.historyAvailable?submissions.filter(item=>item.status==='in_review'):submissions});
    const item=submissions.find(entry=>entry.id===path.submissionId);
    if (!item) return missing;
    if (op==='getIntegrationReview') return ok(item);
    if (w.editions.invalidatedDigest && item.id==='pending') {
      if (body.action!=='approve_and_publish' || body.expectedStatus!==item.status ||
          body.expectedDigest!==w.editions.invalidatedDigest || body.reason!=='The release matches the declared capabilities and verified digest.')
        return conflict('Review the current version.');
      w.editions.refreshed=true;
      return conflict('This release changed. Reload the current evidence before deciding.');
    }
    if (mode==='review-stale' && !w.editions.refreshed) {
      w.editions.refreshed=true;
      return conflict('This release changed. Reload the current evidence before deciding.');
    }
    if (body.expectedStatus!==item.status || body.expectedDigest!==item.bundleDigest || item.proofStatus!=='verified') return conflict('Review the current version.');
    if (body.action==='withdraw' && item.status==='published') item.status='withdrawn';
    else if (item.status==='in_review' && body.action==='approve_and_publish') {
      item.status='published';
      item.releaseId='integration-'+item.id;
    } else if (item.status==='in_review' && body.action==='request_changes') item.status='changes_requested';
    else return conflict('This release is not eligible for that decision.');
    item.reviewNote=body.reason!;
    return ok(item,201);
  }
  if (!handled.has(op)) return;
  const team=w.teams.find(t=>t.id===path.teamId);
  if (!team) return missing;
  const {teamId,mode,receipts,retained,submissions,listings,releases,coverage}=w.editions;
  const own=teamId===team.id;
  const row=receipts.find(r=>r.id===path.receiptId && r.teamId===team.id);
  const record=retained.get(path.receiptId!);
  const grant=coverage.get(team.id);
  if (op==='getCoverage') return grant?.listingId===path.listingId?ok(grant):missing;
  if (op==='listReceipts') return ok({items:own?receipts:[]});
  if (op==='getReceipt') return ok(row);
  if (op==='getRetainedRelease') return row?ok(record):missing;
  if (!own||team.role!=='owner') return denied;
  const scope={installationId:w.installation.id,teamId};
  const base='/dashboard/teams/'+team.slug;
  const pub=base+'/publishing';
  const draft=releases.find(r=>r.id===body.draftReleaseId&&r.status==='draft');
  const listing=listings.find(r=>r.id===(path.listingId??body.listingId??draft?.listingId));
  switch(op) {
    case 'acquireRelease': {
      const release=w.releases.find(r=>r.id===body.releaseId && r.status==='published');
      const product=w.listings.find(l=>l.id===release?.listingId && l.status==='published');
      if (!release||!product) return missing;
      if (receipts.some(r=>r.releaseId===release.id && r.platformTitle===product.title)) return conflict('Already acquired.');
      const item=receipt('receipt-'+w.revision,teamId,product.title,release.version,mode);
      item.releaseId=release.id;
      item.pin=structuredClone(release.pin);
      delete item.orderId;
      receipts.push(item);
      retained.set(item.id,{id:'registry-'+item.id,releaseId:item.releaseId,receiptId:item.id,status:'upstream_only'});
      return ok(item,201);
    }
    case 'retainRelease': {
      if (!record || !row || row.pin.kind!=='release') return missing;
      if (record.status==='copying') return conflict('A registry copy is already in progress.');
      const change=submittedDecision(w.installation,time,{id:'retain-'+row.id,action:'retain_release',scope,
        back:base+'/marketplace/acquisitions/'+row.id,
        record:{target:row.platformTitle+' '+row.version,submit:'Verify retained copy',proof:'Image digests verified in the workspace registry.',
          changes:['Copy the acquired images into the workspace registry.','Check the copied image and recipe against the receipt.']},
        complete:()=>{record.status='verified_offline';record.pin=retainedCopy(row);row.retainedArtifactId=record.id;}});
      w.change=change;
      record.status='copying';
      return ok(recordDecision(change,change.decision!,'applying'),202);
    }
    case 'listIntegrationSubmissions':return ok({items:submissions});
    case 'getIntegrationSubmission':return ok(submissions.find(s=>s.id===path.submissionId));
    case 'submitIntegrationPackage': {
      if (body.package!.startsWith('@platfolio/') && body.proof!=='provenance') return conflict('Official releases require a provenance attestation.');
      if (submissions.some(s=>s.package===body.package && s.version===body.version)) return conflict('Submit a new exact version.');
      const item=submission('submission-'+w.revision,body.package!,body.version!,body.proof==='provenance'?'in_review':'verification_pending');
      submissions.unshift(item);
      return ok(item,201);
    }
    case 'listPublishingListings':return ok({items:listings});
    case 'getPublishingListing':return ok(listing);
    case 'listPublishingReleases':return listing?ok({items:releases.filter(r=>r.listingId===listing.id)}):missing;
    case 'createListing':
    case 'updateListing': {
      if (listings.some(r=>r.slug===body.slug && r!==listing)) return conflict('This listing address is in use.');
      const input=body as unknown as Model['Listing'];
      if (op==='createListing') {
        const item:Model['Listing']={...input,id:body.slug!,publisher:team.profile!,status:'draft'};
        listings.unshift(item);
        return ok(item,201);
      }
      if (!listing || listing.status!=='draft') return missing;
      if (request.headers.get('if-match')!=='"'+w.revision+'"') return problem(412,'Review the current listing.');
      Object.assign(listing,input);
      return ok(listing);
    }
    case 'draftRelease': {
      if (!listing || listing.status==='retired') return missing;
      if (mode==='unavailable'||(mode==='ineligible'&&body.delivery==='public_upstream')) return conflict('Verify registry access or choose a private delivery method.');
      const tagged = (body as unknown as { taggedCompose?: Model['TaggedComposeSelection'] }).taggedCompose;
      const refused=w.editions.pullRefused && mode==='hub-tagged' && listing.id==='treedx' &&
        tagged?.repository==='fractalsynapse/treedx' && tagged.tag==='0.0.0-platfolio.63db8d5.ghcr' &&
        tagged.composePath==='compose.platfolio.yaml' && body.delivery==='public_upstream' && body.visibility==='published';
      if (tagged && (mode === 'hub-tagged-blocked' || refused)) return problem(422, 'The pinned image could not be pulled from the public registry.');
      const version=tagged?.tag||body.version||'0.2.4';
      if (releases.some(r=>r.listingId===listing.id && r.version===version)) return conflict('Choose a new version.');
      const release:Model['Release']={id:listing.id+'-'+version,listingId:listing.id,kind:listing.kind,version,
        delivery:body.delivery as NonNullable<Model['Release']['delivery']>,...(body.changes?{changes:body.changes}:{}),status:'draft',
        pin:body.pin as unknown as Model['Pin']??{kind:'release',digest:digest(version),recipeDigest:digest('recipe-'+version),releaseId:version}};
      releases.unshift(release);
      return ok(release,201);
    }
  }
  if (!listing) return missing;
  const publish=op==='planPublication';
  const tagged = publish && listing.slug === 'treedx' && mode.startsWith('hub-tagged');
  if (publish && (!draft || draft.pin.digest!==body.expectedPinDigest)) return conflict('The selected release changed.');
  const access=op==='planCoverage';
  const target=access?body.buyerTeamId:publish?draft!.version:body.state;
  const label=access?body.action==='grant'?'Grant coverage':'Revoke coverage':publish?'Publish release':'Change visibility';
  w.change=submittedDecision(w.installation,time,{id:tagged?'publish-treedx-tagged':listing.id+'-'+op+'-'+w.revision,action:tagged?'publish_release':op,scope,back:pub+'/'+listing.id,
    record:{target:listing.title,submit:label,changes:[label+' · '+target,access && body.endsAt?'Ends '+body.endsAt:'Keep existing acquisition receipts.'],proof:'Verified '+target},
    complete:()=>{
      if (access) coverage.set(body.buyerTeamId!,{teamId:body.buyerTeamId!,listingId:listing.id,state:body.action==='grant'?'active':'revoked',...(body.endsAt?{endsAt:body.endsAt}:{})});
      else if (publish && draft) {
        draft.status='published';draft.publishedAt=time;listing.latestReleaseId=draft.id;listing.status='published';
        w.releases.unshift(structuredClone(draft));
      } else listing.status=body.state as Model['Listing']['status'];
      if (!access) {
        const entry=w.listings.find(row=>row.id===listing.id);
        if (entry) Object.assign(entry,structuredClone(listing));
        else w.listings.push(structuredClone(listing));
      }
    }});
  if (tagged) w.change.plan.publication = publication('publish-treedx-tagged', [listing.summary ?? '', 'Use the exact public image.']);
  return ok(w.change.plan,201);
}

// A signed-in buyer receives a covered release. This does not change the
// deployed version, start a copy, replace an earlier pin or change the team.
const buyer='product-engineering';
const previous='field-021';
const update='field-023';

// Both acquired versions must still have their independently verified local images.
export function stagingPins(w:World) {
  if (w.scenario!=='edition-pins' || w.editions.teamId!==buyer || w.writes.size) return;
  const images:string[]=[];
  for (const [id,version] of [['field-021','0.2.1'],['field-022','0.2.2']] as const) {
    const rows=w.editions.receipts.filter(row=>row.id===id);
    const saved=w.editions.retained.get(id);
    const expected=receipt(id,buyer,'Field Notes',version,'pins');
    if (!isDeepStrictEqual(rows,[expected]) || saved?.receiptId!==id || saved.releaseId!==version ||
        saved.status!=='verified_offline' || !isDeepStrictEqual(saved.pin,retainedCopy(expected)) ||
        !saved.evidence?.some(e=>e.source==='provider' && e.freshness==='current' && e.result==='verified')) return;
    images.push(expected.pin.images![0]!.digest);
  }
  return images;
}
const library='/dashboard/teams/product-engineering/marketplace/acquisitions';
export const receiptEvents={
  login:{label:'Open PF-1048 from a signed-out browser',repository:'registry.example',
    path:library+'/'+previous+'?authenticate=1',scenario:'edition-sign-in'},
  applied:{label:'Inspect verified PF-1048 staging deployment',repository:'registry.example',
    path:'/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/field-notes-staging',scenario:'app-purchase'},
  issued:{label:'Open the PF-1048 acquisition receipt',repository:'registry.example',path:library+'/'+previous,scenario:'edition-receipt'},
  upstream:{label:'Open the public upstream receipt',repository:'registry.example',path:library+'/'+update,scenario:'edition-public'},
  scoped:{label:'Find the private upstream acquisition',repository:'private.studio.example',path:library,scenario:'edition-private'},
} as const;
export type ReceiptEvent=keyof typeof receiptEvents;
export const buyerSource=(event:ReceiptEvent)=>event==='issued'?'dashboard-teams-product-engineering-marketplace-b75ee433':'dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-021-previously-acquired-ada8b1df';

function buyerCoverage(w:World) {
  const {receipts,retained,coverage,teamId}=w.editions;
  const item=receipts.find(r=>r.id===previous);
  const old=retained.get(previous);
  const grant=coverage.get(buyer);
  if (w.scenario!=='edition-retained' || w.installation.id!=='studio' || w.installation.role!=='spoke' ||
      w.session.installationId!==w.installation.id || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      !w.teams.some(t=>t.role==='owner' && t.id===buyer) || teamId!==buyer ||
      item?.teamId!==buyer || item.platformTitle!=='Field Notes' || item.version!=='0.2.1' || item.orderId!=='PF-1048' ||
      old?.status!=='verified_offline' || old.pin?.digest!==item.pin.digest || old.pin?.recipeDigest!==item.pin.recipeDigest ||
      grant?.state!=='active' || grant.teamId!==buyer || grant.initialReleaseId!==item.releaseId ||
      !grant.coveredReleaseIds?.includes(item.releaseId) || !grant.endsAt || grant.endsAt<=time) return;
  return grant;
}

function privateBuyer(w:World) {
  return w.scenario==='private-marketplace' && w.installation.id==='studio' && w.installation.role==='spoke' &&
    w.session.installationId===w.installation.id && w.session.verifiedPrimaryEmail==='adrian@studio.example' &&
    w.teams.some(t=>t.role==='owner' && t.id===buyer) && w.editions.teamId===buyer;
}

export function receiveReceipt(w:World,event:ReceiptEvent) {
  if (event==='login') {
    if (!buyerCoverage(w) || w.writes.size || w.editions.loginRequested ||
        !isDeepStrictEqual(w.editions.receipts[0],receipt(previous,buyer,'Field Notes','0.2.1','public'))) return false;
    w.editions.loginRequested=true;
    return true;
  }
  if (event==='applied') {
    // A completed provider observation may add an application to this private inventory.
    // Never replace an existing app, running deployment or retained purchase.
    const item=w.editions.receipts.find(r=>r.id===previous);
    const id=buyer+'-field-notes';
    if (!buyerCoverage(w) || !item || w.writes.size || w.apps.some(a=>a.id===id || (a.teamId===buyer && a.slug==='field-notes')) ||
        w.deployments.environments.has(id) || w.deployments.entries.some(d=>d.id==='field-notes-staging') ||
        !isDeepStrictEqual(w.editions.retained.get(previous)?.pin,retainedCopy(item))) return false;
    const app:Model['App']={id,teamId:buyer,slug:'field-notes',displayName:'Field Notes',kind:'hosted_application',
      state:'running',environments:['production','staging']};
    const result=journal(w.installation,[app],time,'app-purchase',item);
    w.apps.push(app);
    w.deployments.entries.push(...result.entries);
    w.deployments.environments.set(id,result.environments.get(id)!);
    return true;
  }
  if (event==='issued') {
    // Synchronize the private team's existing marketplace purchases. No
    // checkout, registry write or entitlement on another team is performed.
    const {receipts,retained,coverage,listings}=w.editions;
    const field=listings.find(l=>l.title==='Field Notes' && l.status==='published');
    if (!privateBuyer(w) || !field || receipts.length || retained.size || coverage.has(buyer)) return false;
    const original=receipt(previous,buyer,field.title,'0.2.1','public');
    receipts.push(original,receipt('identity-130',buyer,'Shared Identity','1.3.0','public'),
      receipt('workbench-040',buyer,'Workbench','0.4.0','public'));
    for (const row of receipts) retained.set(row.id,{id:'registry-'+row.id,receiptId:row.id,releaseId:row.releaseId,
      status:'upstream_only',evidence:[{source:'provider',freshness:'current',observedAt:time,result:'verified',
        reference:'Recipe and image digests match.'}]});
    coverage.set(buyer,{teamId:buyer,listingId:field.id,state:'active',endsAt:original.coverageUntil!,
      initialReleaseId:original.releaseId,coveredReleaseIds:[original.releaseId]});
    return true;
  }
  const grant=buyerCoverage(w);
  const {receipts,retained}=w.editions;
  if (!grant || !Object.hasOwn(receiptEvents,event) || grant.coveredReleaseIds?.includes('0.2.3') ||
      receipts.map(r=>r.id).join()!=='field-021,identity-130,workbench-040' || retained.has(update)) return false;
  const row=receipt(update,buyer,'Field Notes','0.2.3',event==='scoped'?'private':'public');
  if (row.coverageUntil!==grant.endsAt || row.pin.images?.[0]?.repository!==receiptEvents[event].repository+'/'+update)
    return false;
  receipts.unshift(row);
  grant.coveredReleaseIds!.push(row.releaseId);
  retained.set(update,{id:'registry-'+update,receiptId:update,releaseId:row.releaseId,status:'upstream_only',
    evidence:[{source:'provider',freshness:'current',observedAt:time,result:'verified',reference:'Recipe and image digests match.'}]});
  return true;
}

export function receiptNotice(w:World,event:ReceiptEvent,prefix:string) {
  const {label,path,repository}=receiptEvents[event];
  const row=w.editions.receipts[0];
  if (!row) return new Response(null,{status:409});
  if (event==='login') {
    if (!w.editions.loginRequested || !buyerCoverage(w) || row.id!==previous || w.writes.size)
      return new Response(null,{status:409});
    // Only the viewer needs the local issuer selector. The anonymous gateway
    // saves the original receipt path as the continuation.
    const address=prefix?prefix+path:library+'/'+previous;
    return new Response(`<!doctype html><html lang="en"><title>Private purchase</title><main>
      <h1>Product Engineering</h1><p>To adrian@studio.example</p><p>PF-1048 · Field Notes 0.2.1 · Local access required</p>
      <a href="${address}">${label}</a></main></html>`,{headers:{'content-type':'text/html; charset=utf-8',
      'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
  }
  const issued=event==='issued';
  if (event==='applied') {
    const deployment=w.deployments.entries.find(d=>d.id==='field-notes-staging');
    const appId=buyer+'-field-notes';
    const environment=w.deployments.environments.get(appId)?.find(e=>e.name==='staging');
    if (!buyerCoverage(w) || row.id!==previous || deployment?.scope.installationId!=='studio' ||
        deployment.scope.teamId!==buyer || deployment.scope.appId!==appId || deployment.scope.environment!=='staging' ||
        deployment.state!=='succeeded' || !isDeepStrictEqual(deployment.applied,row.pin) ||
        !isDeepStrictEqual(environment?.applied,row.pin) || !deployment.evidence.some(e=>e.source==='application' && e.result==='verified'))
      return new Response(null,{status:409});
    return new Response(`<!doctype html><html lang="en"><title>Verified deployment</title><main>
      <h1>Product Engineering</h1><p>To adrian@studio.example</p><p>Field Notes 0.2.1 · registry.example/field-021</p>
      <p>PF-1048 · Staging verified</p><p>${row.pin.images![0]!.digest}</p>
      <a href="${prefix+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html; charset=utf-8',
      'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
  }
  if (issued ? !privateBuyer(w) || row?.id!==previous || row.teamId!==buyer || row.orderId!=='PF-1048' ||
      row.releaseId!=='0.2.1' || w.editions.coverage.get(buyer)?.initialReleaseId!==row.releaseId ||
      w.editions.retained.get(previous)?.status!=='upstream_only' :
      !buyerCoverage(w)?.coveredReleaseIds?.includes('0.2.3') || row?.id!==update || row.teamId!==buyer ||
      row.releaseId!=='0.2.3' || row.pin.images?.[0]?.repository!==repository+'/'+update ||
      w.editions.retained.get(update)?.status!=='upstream_only') return new Response(null,{status:409});
  return new Response(`<!doctype html><html lang="en"><title>Covered release</title><main>
    <h1>Product Engineering</h1><p>To adrian@studio.example</p><p>Field Notes ${row.releaseId} · ${repository}/${row.id}</p>
    <p>PF-1048 · ${issued?'Purchase synchronized. Registry copy pending.':'Field Notes 0.2.1 remains available offline.'}</p>
    <a href="${prefix+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html; charset=utf-8',
    'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
