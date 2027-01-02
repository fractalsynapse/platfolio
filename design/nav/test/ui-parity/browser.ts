import {sandboxMail,sandboxNotice} from '../../../fixtures/runtime/sandbox-mail.ts';
import {harborNotice} from '../../../fixtures/runtime/harbor-mail.ts';
import {releaseMail,releaseNotice} from '../../../fixtures/runtime/release-mail.ts';
import {acquisitionMail,acquisitionNotice} from '../../../fixtures/runtime/acquisition-mail.ts';
import {launchNotice} from '../../../fixtures/runtime/launch-mail.ts';
import {fleetNotice} from '../../../fixtures/runtime/fleet-mail.ts';
import {refusePull} from '../../../fixtures/runtime/tagged-mail.ts';
import {buyerNotice} from '../../../fixtures/runtime/buyer-mail.ts';
import {eligibilityNotice} from '../../../fixtures/runtime/eligibility-mail.ts';
import {sellerHistoryNotice} from '../../../fixtures/runtime/seller-history.ts';
import {billingNotice,statement} from '../../../fixtures/runtime/billing-mail.ts';
import {configureDock} from '../../../fixtures/operations/dock-condition.ts';
import {supportNotice} from '../../../fixtures/runtime/support-mail.ts';
import {observeDraft} from './dock-actions.ts';
import {domainNotice,domainContext} from '../../../fixtures/runtime/domain-mail.ts';
import {reviewerNotice} from '../../../fixtures/runtime/reviewer-mail.ts';
import {connectionNotice,connectionScope} from '../../../fixtures/runtime/connection-mail.ts';
import {packageNotice,packageContext} from '../../../fixtures/runtime/integration-mail.ts';
import {teamPriorities,savedLink,merger,publicNotice,proposalNotice,ownerLink,ownerLedger,ballotMail,ballotMessage} from '../../../fixtures/runtime/ballot-mail.ts';
import {studioMail,studioMessage} from '../../../fixtures/runtime/studio-mail.ts';
import {loseGrant} from '../../../fixtures/operations/connections.ts';
import {expireImportGrant} from '../../../fixtures/operations/apps.ts';
import {queueOrderEvent} from '../../../fixtures/operations/commerce.ts';
import {receiveStarter} from '../../../fixtures/operations/editions.ts';
import {publisherMail,publisherMessage,hubPath} from '../../../fixtures/runtime/publisher-mail.ts';
import {receiveReceipt,receiptNotice} from '../../../fixtures/operations/editions.ts';
import {decisionMail,receiveActivity} from '../../../fixtures/operations/decision-notice.ts';
import {observeAgent,agentMessage} from '../../../fixtures/operations/agent-notices.ts';
import {migrationMessage,observeDependency} from '../../../fixtures/runtime/dependency-events.ts';
import {accessNotification,requestNotification} from '../../../fixtures/runtime/access-notification.ts';
import {failNextEnrollment} from '../../../fixtures/operations/setup.ts';
import {receiveRecoveryAlert,recoveryMessage} from '../../../fixtures/operations/rollback-alert.ts';
import {savedMarketplace} from '../../../fixtures/runtime/saved-marketplace.ts';
import {choices} from '../../../viewer/catalog/dns.ts';
import {observeZone} from '../../../fixtures/operations/dns-choice.ts';
import {connections} from './connections.ts';
import {installed} from './installed.ts';
import {catalogEvent} from '../../../fixtures/operations/store.ts';
import { receiveReview } from '../../../fixtures/operations/editions.ts';
import {observeTeam,reissueInvitation} from '../../../fixtures/operations/team-events.ts';
import {observeService} from '../../../fixtures/managed/events.ts';
import { observeAppDomain } from '../../../fixtures/operations/domains.ts';
import { observeReview } from '../../../fixtures/operations/decisions.ts';
import { advanceCheckpoint, refreshStoppedSummary } from '../../../fixtures/operations/recovery.ts';
import { pollResponses } from './transitions.ts';
import { tick, observeResume, progressObservation, expectCredentialFailure } from '../../../fixtures/operations/lifecycle.ts';
import {openApproved,projectEntry,projectPath,sessionResponse,verifyProject} from './approved-origin.ts';
import {openFunding,pendingFunding,creditPath} from './funding.ts';
import {linkFunding} from '../../../fixtures/operations/credits.ts';
import {supportConsent} from '../../../fixtures/operations/triage.ts';
import {agentPath,consentPath} from './support-consent.ts';
import { notifyRelease, revokeMembership, observeFieldNotes } from '../../../fixtures/entities/world.ts';
import { workbenchHealth } from '../../../fixtures/entities/deployments.ts';
import { publicationEvent } from '../../../fixtures/operations/publication-event.ts';
import {addressMail,observeAccount} from '../../../fixtures/operations/account-events.ts';
import {backupMail,backupMessage} from '../../../fixtures/runtime/backup-mail.ts';
import {invitationMail} from '../../../fixtures/runtime/invitation-mail.ts';
import { issuerNavigation } from './issuer-navigation.ts';
import { inventory, type Inventory } from './inventory.ts';
import { quality } from './quality.ts';
import { createHash } from 'node:crypto';
import { signatures } from './policy.ts';
import { transition, type Action } from './transitions.ts';
import { syntheticDisplay } from '../../../fixtures/runtime/display.ts';
import { issuer } from '../issuer/server.ts';
import { formContext, initialIdentity } from '../../../fixtures/scenarios/identity.ts';
import { settleLayout, feedbackReady, settledInputs, launchGuideReady } from './ready.ts';
import { changed, type Result } from './evidence.ts';
import { needsServerInputs } from './inputs.ts';
import { initialControls } from '../../../fixtures/runtime/controls.ts';
import { feedback } from '../../src/server/feedback.ts';
import { releasePaths,reviewOnSpoke } from './hub-release.ts';
import { verifyHandoff } from './handoffs.ts';
import { entries, sessionScreen } from './probes.ts';
import { identityTarget } from '../../../viewer/catalog/targets.ts';
import { chromium, type Page, type Browser } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type OutputInfo } from 'sharp';
import { catalog } from '../../../viewer/catalog/index.ts';
import { timestamp } from '../../../fixtures/entities/world.ts';
import { start } from '../server.ts';
import { compare, inspect, type Difference } from './inspect.ts';
import { lane, handle } from './host.ts';

const output = process.argv[2]!;
const options = process.argv.slice(3);
const explain = options.includes('--explain');
if (explain) options.splice(options.indexOf('--explain'), 1);
const ballotStudy = options[0] === '--ballot-study' || options[0] === '--ballot-pair';
const stagingStudy = options[0] === '--staging-study';
const linkStudy = options[0] === '--link-study';
const discovering = options[0] === '--inventory';
const probing = options[0] === '--probe-links';
const actions = options[0] === '--actions' || probing;
const control = options[0] === '--controls';
const replay = options[0] === '--states';
const journey = options[0] === '--journeys';
const selected = new Set(
  options.slice(stagingStudy || ballotStudy || linkStudy || discovering || actions || control || replay || journey ? 1 : 0),
);
const screens = Object.entries(entries).filter(([id]) => !selected.size || selected.has(id));
if (!screens.length || (selected.size && screens.length !== selected.size))
  throw Error('Unknown screen selection');
function needsControl(id: string) {
  const file = join(output, 'screens', id + '.json');
  if (!existsSync(file)) return false;
  const entry = original(id);
  return entry.status === 'different' || (entry.results.some(changed) && needsJourney(id));
}
function needsJourney(id: string) {
  const policy = entries[id]?.parity;
  return !!policy && !['route', 'outcome'].includes(policy.journey);
}
function original(id: string) {
  return JSON.parse(readFileSync(join(output, 'screens', id + '.json'), 'utf8')) as Result;
}
const widths = [1440, 768, 360];
const themes = ['light', 'dark'] as const;
const absolute = (label: string, source: string) => join(output, 'images', label + '-' + source + '.png');

async function pixels(a: Buffer, b: Buffer, label: string) {
  if (a.equals(b)) return 0;
  const [web, nav] = (await Promise.all(
    [a, b].map(async (buf) => sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })),
  )) as [{ data: Buffer; info: OutputInfo }, { data: Buffer; info: OutputInfo }];
  const width = Math.max(web.info.width, nav.info.width),
    height = Math.max(web.info.height, nav.info.height);
  if (width * height > 50_000_000) throw new Error('Screenshot exceeds review size limit');
  const overlay = Buffer.alloc(width * height * 4);
  let changed = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (
        x < web.info.width &&
        x < nav.info.width &&
        y < web.info.height &&
        y < nav.info.height &&
        web.data.readUInt32LE((y * web.info.width + x) * 4) ===
          nav.data.readUInt32LE((y * nav.info.width + x) * 4)
      )
        continue;
      overlay.writeUInt32LE(0xce5615ef, (y * width + x) * 4);
      changed++;
    }
  if (changed) {
    writeFileSync(absolute(label, 'web'), a);
    writeFileSync(absolute(label, 'design'), b);
    await sharp(overlay, { raw: { width, height, channels: 4 } })
      .png()
      .toFile(absolute(label, 'diff'));
  }
  return changed;
}

const paused = new WeakSet<Page>();
async function settle(p: Page) {
  if (paused.has(p)) {
    await p.evaluate(async () => {
      document.documentElement.getBoundingClientRect();
      await document.fonts.ready;
    });
    return p.clock.runFor(32);
  }
  await settleLayout(p);
}

async function sample(
  web: Page,
  nav: Page,
  prefix: string,
  id: string,
  width: number,
  theme: 'light' | 'dark',
  state = 'entry',
) {
  const pages = [web, nav];
  await Promise.all(
    pages.map(async (page) => {
      if (page.viewportSize()?.width !== width) await page.setViewportSize({ width, height: 950 });
      await page.emulateMedia({ colorScheme: theme });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      await settle(page);
    }),
  );
  const [a, b] = await Promise.all([inspect(web, ''), inspect(nav, prefix)]);
  const diffs = compare(a, b);
  const label = [
    control ? id + '-control' : journey ? id + '-journey' : replay ? id + '-state' : id,
    width,
    theme,
    state,
  ].join('-');
  const [left, right] = await Promise.all(
    [web, nav].map((p) =>
      p.screenshot({ animations: 'disabled', caret: 'hide', fullPage: true, timeout: 10000 }),
    ),
  );
  const changed = await pixels(left!, right!, label);
  const counts: Record<string, number> = {};
  const examples: Difference[] = [];
  for (const diff of diffs) {
    const key = diff.field;
    if (!counts[key] && examples.length < 12) examples.push(diff);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  if (diffs.length) writeFileSync(join(output, 'details', label + '.json'), JSON.stringify(diffs, null, 2));
  const audit =
    !control && !journey && !replay && state === 'entry'
      ? {
          web: await quality(web),
          design: await quality(nav),
          pixels: createHash('sha256').update(right!).digest('hex'),
          semantics: createHash('sha256').update(JSON.stringify(b)).digest('hex'),
        }
      : undefined;
  // Keep each explicit diagnostic capture independently attributable to
  // its reference cell, including tablet, compact and dark presentations.
  if (explain && audit)
    writeFileSync(join(output,'details',label+'.entry.json'),JSON.stringify(b));
  if (explain && audit && width === 1440 && theme === 'light')
    writeFileSync(join(output, 'details', id + '.entry.json'), JSON.stringify(b));
  // Separate migration evidence. Ordinary parity runs never edit the DOM.
  if (stagingStudy && audit && catalog.screens[id]!.scenario !== 'commerce-development-contributor') {
    const {stagingPresentation} = await import('./staging-presentation.ts');
    const [previous] = await stagingPresentation(nav, prefix, settle, false);
    return {label,width,theme,state,changed,counts,examples,audit,previous};
  }
  if (options[0] === '--ballot-study' && audit) {
    const link = nav.getByRole('link',{name:'Team priorities',exact:true});
    if (!await link.count()) return {label,width,theme,state,changed,counts,examples,audit};
    const card = nav.locator('main section.panel.panel-body').filter({has:link});
    const href = await link.getAttribute('href');
    const forms = await card.locator('form').count();
    const controls = await card.locator('button,input,select,textarea,a').count();
    const marker = await card.evaluateHandle(el => {
      const placeholder = document.createComment('ballot');
      el.replaceWith(placeholder);
      for (let p=placeholder.parentElement;p;p=p.parentElement) p.scrollTo({top:0,behavior:'instant'});
      return {el,placeholder};
    });
    await settle(nav);
    const outside = {
      semantics:createHash('sha256').update(JSON.stringify(await inspect(nav,prefix))).digest('hex'),
      pixels:createHash('sha256').update(await nav.screenshot({animations:'disabled',caret:'hide',fullPage:true,timeout:10000})).digest('hex'),
    };
    await marker.evaluate(({el,placeholder})=>placeholder.replaceWith(el));
    await marker.dispose();
    return {label,width,theme,state,changed,counts,examples,audit,outside,href,forms,controls};
  }
  if (linkStudy && audit) {
    if (catalog.screens[id]!.url?.includes('/configuration?setup=')) {
      // Restore only the former public link with the same listing and release.
      const marker=await nav.evaluateHandle(()=>{
        const changes:[HTMLAnchorElement,string][]=[];
        for (const a of document.querySelectorAll<HTMLAnchorElement>('main a[href]')) {
          const url=new URL(a.href);
          const listing=url.searchParams.get('listing');
          const release=url.searchParams.get('release');
          if (!listing || !release || !a.textContent?.endsWith(' release notes')) continue;
          const team=location.pathname.split('/apps/')[0]!.split('/dashboard/teams/')[1];
          const expected='/dashboard/teams/'+team+'/marketplace?'+new URLSearchParams({listing,release});
          if (!team || a.getAttribute('href')!==expected || url.origin!==location.origin) throw Error('Wrong release scope');
          changes.push([a,a.getAttribute('href')!]);
          a.setAttribute('href','/marketplace/'+encodeURIComponent(listing)+'/releases/'+encodeURIComponent(release));
        }
        return changes;
      });
      const count=await marker.evaluate(changes=>changes.length);
      if (count>1) throw Error('Duplicate setup release links');
      const previous={
        semantics:createHash('sha256').update(JSON.stringify(await inspect(nav,prefix))).digest('hex'),
        pixels:audit.pixels,design:await quality(nav),
      };
      await marker.evaluate(changes=>{for(const [a,href] of changes)a.setAttribute('href',href)});
      await marker.dispose();
      return {label,width,theme,state,changed,counts,examples,audit,previous,count};
    }
    if (['proposals','proposal','team-proposals'].includes(catalog.screens[id]!.page)) {
      // Only the study run reconstructs the former explicit Active query.
      const marker = await nav.evaluateHandle(() => {
        const changes: [HTMLAnchorElement,string][] = [];
        for (const a of document.querySelectorAll<HTMLAnchorElement>('main a[href]')) {
          const name=a.textContent?.trim();
          if (!a.closest('.catalog-tabs,.proposal-results,.catalog-next') &&
              !['Clear filters','Back to proposals','Restart the list'].includes(name ?? '')) continue;
          const url = new URL(a.href);
          if (url.origin!==location.origin || !url.pathname.includes('/proposals') || url.searchParams.has('delivery')) continue;
          const href = a.getAttribute('href')!;
          changes.push([a,href]);
          a.setAttribute('href',url.pathname+'?delivery=active'+(url.search?'&'+url.search.slice(1):''));
        }
        return changes;
      });
      const original = await inspect(nav,prefix);
      const previous = {
        semantics:createHash('sha256').update(JSON.stringify(original)).digest('hex'),
        pixels:audit.pixels, design:await quality(nav),
      };
      await marker.evaluate(changes=>{for(const [a,href] of changes) a.setAttribute('href',href)});
      await marker.dispose();
      return {label,width,theme,state,changed,counts,examples,audit,previous};
    }
    const reconnect=catalog.screens[id]!.scenario==='review-deploy-workbench-staging-041-resumed';
    const editions = catalog.screens[id]!.page==='team-proposal-priorities';
    const guide = catalog.screens[id]!.url!.startsWith('/docs/');
    const promotion = catalog.screens[id]!.scenario?.startsWith('promotion-');
    const history = catalog.screens[id]!.scenario==='promotion-verified';
    const links = pages.map((p) =>
      reconnect ? p.locator('p.workspace-notice[role=status]') :
      editions ? p.getByRole('region',{name:'Proposal revisions'}) :
      p.getByRole('link', { name: promotion ? history?'Deployment history':'Refresh progress' : guide ? 'Help and documentation' : 'View plan', exact: true }),
    );
    const cardinality = await Promise.all(links.map((link) => link.count()));
    if (cardinality.some((n) => n !== 0)) {
      if (cardinality.some((n) => n !== 1)) throw Error('Non-unique study link ' + id);
      const paths = await Promise.all(
        links.map(async (link, i) => {
          if (reconnect) {
            if (await link.innerText()!=='Railway reconnected to the original project. The release is still 0.4.1.')
              throw Error('Incorrect provider recovery observation');
            return catalog.screens[id]!.url!;
          }
          if (editions) {
            const expected = new URL(catalog.screens[id]!.url!,pages[i]!.url());
            if (await link.getByRole('link').count()!==2) throw Error('Expected exactly two editions');
            for (const [key,label] of [['current','Revision 2'],['original','Revision 1']] as const) {
              const target=link.getByRole('link',{name:label,exact:true});
              expected.searchParams.set('revisionId',key);
              if (await target.getAttribute('href')!==expected.pathname+expected.search)
                throw Error('Wrong edition link: '+id);
            }
            return catalog.screens[id]!.url!;
          }
          const href = await link.evaluate((a) => new URL((a as HTMLAnchorElement).href).pathname);
          return i && href.startsWith(prefix + '/') ? href.slice(prefix.length) : href;
        }),
      );
      if (
        paths[0] !== paths[1] ||
        (editions ? paths[0]!==catalog.screens[id]!.url : promotion ? paths[0] !== (history ? '/dashboard/teams/product-engineering/apps/field-notes/environments/production/deployments' :
            catalog.screens[id]!.url) : guide ? paths[0] !== '/docs' : !/^\/dashboard\/changes\/[^/]+$/.test(paths[0]!))
      )
        throw Error('Unexpected study targets ' + id);
      const anchor = links[1]!;
      const marker = await anchor.evaluateHandle((a) => {
        const placeholder = document.createComment('plan link');
        a.replaceWith(placeholder);
        return { a, placeholder };
      });
      await settle(nav);
      const original = await inspect(nav, prefix);
      const prior = await nav.screenshot({
        animations: 'disabled',
        caret: 'hide',
        fullPage: true,
        timeout: 10000,
      });
      const previous = {
        semantics: createHash('sha256').update(JSON.stringify(original)).digest('hex'),
        pixels: createHash('sha256').update(prior).digest('hex'),
        design: await quality(nav),
      };
      await marker.evaluate(({ a, placeholder }) => placeholder.replaceWith(a));
      await marker.dispose();
      await settle(nav);
      return { label, width, theme, state, changed, counts, examples, audit, previous, href: paths[0] };
    }
  }
  return { label, width, theme, state, changed, counts, examples, audit };
}

async function runCase(
  browser: Browser,
  service: Awaited<ReturnType<typeof lane>>,
  design: string,
  [sourceID, sourceScreen]: (typeof screens)[number],
  action?: Action,
) {
  const id=action?.settlement || action?.creditReturn
    ? action.settlement || action.creditReturn==='confirmed'?'embed-support-platfolio-feedback-pf-1047-4e13caa5':'embed-support-platfolio-feedback-pf-1047-budget-changed-84eed29a'
    : sourceID;
  const s=id===sourceID?sourceScreen:entries[id]!;
  const journey = options[0] === '--journeys' || ((!!action || discovering) && needsJourney(id));
  const results: Awaited<ReturnType<typeof sample>>[] = [];
  const proposed = !!s.proposed || s.state === 'proposed';
  const observations = new Set<string>();
  const record = {
    id:sourceID,
    ...(s.resultActivityTeam && { steps: [] as string[] }),
    ...(journey && { mode: 'journey' as const, steps: [] as string[] }),
    proposed,
    results,
    contracts: { web: [] as string[], design: [] as string[] },
    discovery: undefined as { web: Inventory; design: Inventory } | undefined,
    transition: undefined as Awaited<ReturnType<typeof transition>> | undefined,
    notes: [] as string[],
    errors: [] as string[],
    status: 'unverified',
  };
  const path = s.gateway ?? s.url!.split('?')[0]!;
  if (catalog.pages[s.page]?.identity || identityTarget(s)) {
    if (!keycloak) throw Error('Missing Keycloak renderer');
    const url = new URL(s.url!, design);
    const step = formContext(
      url.pathname as keyof typeof initialIdentity,
      url.searchParams.get('step') ?? '',
    );
    const prefix = '/preview/' + crypto.randomUUID() + '/' + id;
    const owner=action && step==='required' ? await service.prepare(id,'identity-owner','/dashboard/setup') :
      action?.privateLogin ? await service.prepare(id,'identity-private','/dashboard') : undefined;
    let site: Promise<string> | undefined;
    const broker = action
      ? await issuerNavigation(
          keycloak.origin,
          () => (site ??= service.prepare(id, 'public', '/').then((p) => p.origin)),
          step==='github' || step==='retry' ? design+prefix : undefined,
          owner ? {origin:owner.origin,handle} : undefined,
          s.scenario==='identity-private',
        )
      : undefined;
    const challenge = new URL('/realms/platfolio/design/' + step, broker?.origin ?? keycloak.origin);
    if (step === 'hub')
      challenge.search = new URLSearchParams({
        platfolio_hub_sign_in: '1',
        state: 'x'.repeat(43),
        redirect_uri: keycloak.origin + '/callback',
      }).toString();
    const pages = await Promise.all(
      [challenge.href, design + prefix + s.url].map(async (address) => {
        const p = await browser.newPage({
          viewport: { width: 1440, height: 950 },
          colorScheme: "light",
          locale: 'en-US',
          timezoneId: 'UTC',
          reducedMotion: 'reduce',
          serviceWorkers: 'block',
        });
        if (action?.standaloneIssuer) await p.context().addCookies([{
          url:new URL(address).origin,name:'local_issuer_session',value:'standalone',httpOnly:true,sameSite:'Strict',
        }]);
        if (action?.loginFailure) await p.context().addCookies([{
          url:new URL(address).origin,name:'local_login_event',value:action.loginFailure,httpOnly:true,sameSite:'Strict',
        }]);
        await p.addInitScript('window.__name = fn => fn');
        await p.route('**/*', (route) =>
          new URL(route.request().url()).origin === new URL(address).origin
            ? route.continue()
            : route.abort(),
        );
        p.on('pageerror', (error) => record.errors.push(error.message));
        p.on('response', (response) => {
          if (response.status() >= 400)
            record.errors.push('Issuer asset unavailable ' + new URL(response.url()).pathname);
        });
        return p;
      }),
    );
    try {
      const statuses = await Promise.all(
        pages.map(async (p, i) => {
          const address = i ? design + prefix + s.url : challenge.href;
          const resp = await p.goto(address);
          if (
            p.url() !== address ||
            resp?.status() !== 200 ||
            !(await p.locator('#kc-page-title').isVisible())
          )
            throw Error('Missing identity challenge ' + step);
          return resp.status();
        }),
      );
      if (discovering) {
        record.discovery = {
          web: await inventory(pages[0]!, ''),
          design: await inventory(pages[1]!, prefix),
        };
        return record;
      }
      if (action) {
        record.transition = await transition(pages[0]!, pages[1]!, prefix, action,undefined,undefined,owner?.run.state);
        if (owner) {
          const trace=await fetch(design+prefix+'/trace');
          if (!trace.ok) throw Error('Missing owner session trace');
          record.contracts.web=signatures(owner.run.state.traces);
          record.contracts.design=signatures((await trace.json()).http);
        }
        return record;
      }
      for (const theme of themes)
        for (const width of widths)
          results.push(await sample(pages[0]!, pages[1]!, prefix, id, width, theme));
      record.notes.push(
        'Keycloak login forms provider · ' + step + ' · disposable realm with synthetic inputs',
      );
      record.status = record.errors.length ? 'unverified' : results.some(changed) ? 'different' : 'match';
      return { ...record, statuses };
    } catch (error) {
      record.errors.push(String(error));
      return record;
    } finally {
      broker?.stop();
      // A cancelled stylesheet request may still be starting the public gateway.
      await site;
      await Promise.all(pages.map((p) => p.close()));
      await fetch(design + prefix + '/reset', { method: 'POST', headers: { origin: design } });
    }
  }
  const dock =
    (s.scenario!.startsWith('report-') && path.endsWith('/domains')) || s.scenario!.startsWith('feedback');
  const inputs =
    replay &&
    (needsServerInputs(s) ||
      dock ||
      original(id).notes.includes('Design supplies a post-action notification on direct entry.'));
  const mode = journey ? 'journey' : !replay ? 'entry' : inputs ? 'inputs' : 'controls';
  const { origin, signedIn, role, notes, run, expectedOutcome, destination, prepared, beginInteraction } =
    await service.prepare(sessionScreen(id), s.scenario!, path, mode, action?.initialInbox,!!action?.dnsChoice,!!action?.supportConsent || !!action?.requestWorkerCode,action?.dockStep==='hub');
  if (replay) {
    record.notes.push(
      inputs
        ? 'Web gateway with local server inputs or synthetic display.'
        : 'Web gateway with browser controls.',
    );
  } else record.notes.push(...notes);
  const prefix = '/preview/' + run.id + '/' + sessionScreen(id);
  const anonymousChecks:string[]=[];
  if (action?.integrationOwner) {
    const response=await fetch(design+prefix+'/fixtures/integration-owner',{method:'POST',headers:{origin:design}});
    if (signedIn || response.status!==204) throw Error('Invalid integration owner session');
  }
  if (action?.hubRelease) {
    // Test the anonymous boundary independently. Never follow the redirect
    // to the issuer or count a request probe as the journey's browser click.
    const release=action.hubRelease==='starter-web/0.1.0'?'/marketplace/starter-web/releases/0.1.0/deploy':releasePaths(action.hubRelease).picker;
    const login='/sign-in?'+new URLSearchParams({next:release});
    for (const base of [origin,design+prefix]) {
      const result=await fetch(base+release,{redirect:'manual'});
      const location=result.headers.get('location');
      if (result.status!==303 || !location || new URL(location,base).href!==base+login)
        throw Error('Wrong anonymous release handoff '+JSON.stringify([result.status,location]));
      anonymousChecks.push((base===origin?'web':'design')+':guest:'+result.status+':'+login);
    }
    const response=await fetch(design+prefix+'/fixtures/hub-operator',{
      method:'POST',headers:{origin:design},body:action.hubRelease,
    });
    if (response.status!==204 || signedIn || run.state.installation.role!=='hub') throw Error('Invalid hub session');
  }
  if (action?.initialInbox) {
    const response=await fetch(design+prefix+'/fixtures/inbox',{
      method:'POST',headers:{origin:design},body:action.initialInbox,
    });
    if (response.status!==204) throw Error('Could not initialize inbox');
  }
  // Cookies are scoped to a host, not a port. Keep the web session cookie
  // out of the design middleware even though both origins use 127.0.0.1.
  const createContext = () =>
    browser.newContext({
      viewport: { width: 1440, height: 950 },
      locale: 'en-US',
      timezoneId: 'UTC',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
      colorScheme: 'light',
    });
  const [live, preview] = await Promise.all([createContext(), createContext()]);
  const managedPin=action?.hubRelease && action.hubRelease!=='starter-web/0.1.0'?action.hubRelease:undefined;
  const spokeLane=managedPin || action?.publisherMail || action?.studioMail || action?.ballotMail || action?.backupMail || action?.privateInvitation?await lane():undefined;
  const projectLane=action?.approvedOrigin?await lane():undefined;
  let approvedDesign:Awaited<ReturnType<typeof start>>|undefined;
  let approved:Awaited<ReturnType<typeof service.prepare>>|undefined;
  const fundingLane=action?.creditIntent || action?.creditRequest || action?.settlement || action?.creditReturn?await lane():undefined;
  let funding:Awaited<ReturnType<typeof service.prepare>>|undefined;
  let spoke:Awaited<ReturnType<typeof service.prepare>>|undefined;
  try {
    if (projectLane) {
      approved=await projectLane.prepare(projectEntry,'domains-before',projectPath,'journey');
      verifyProject(run.state,approved.run.state);
      approvedDesign=await start('design/nav/dist/server/entry.mjs',undefined,'/viewer');
    }
    if (fundingLane) {
      funding=action?.paidInvoice || action?.settlement==='reverse'
        ?await fundingLane.prepare('review-paid-feedback-credits','report-review-paid',creditPath,'journey')
        :action?.settlement==='one'?await fundingLane.prepare('review-one-feedback-credit','report-review-one',creditPath,'journey')
        :await fundingLane.prepare('priority-credits-feedback-pf-1047-credit-review-team-credits-draft-d4a44b50',
          'report-review',creditPath,'journey');
      if (funding.origin===origin || funding.role!=='hub' || role!=='spoke') throw Error('Incorrect funding installation');
      linkFunding(run.state,funding.run.state);
    }
    if (spokeLane) {
      spoke=action?.publisherMail
        ? await spokeLane.prepare(action.destination,publisherMail[action.publisherMail].scenario,hubPath(action.publisherMail),'journey')
        : action?.studioMail
        ? await spokeLane.prepare(action.destination,studioMail[action.studioMail].scenario,studioMail[action.studioMail].path,'journey')
        : action?.ballotMail
        ? await spokeLane.prepare(action.destination,ballotMail[action.ballotMail].scenario,new URL(ballotMail[action.ballotMail].path,origin).pathname,'journey')
        : action?.backupMail
        ? await spokeLane.prepare(action.destination,backupMail[action.backupMail].scenario,'/dashboard/administration/recovery','journey')
        : action?.privateInvitation
        ? await spokeLane.prepare('dashboard-private-workspace-d07e59d2','continue-to-app','/dashboard','journey')
        : await spokeLane.prepare(managedPin==='treeseed/0.1.0'?'managed-app-install':'managed-app-provider-configure','managed','/dashboard','journey');
      const site=run.state.spokes.find(s=>s.id==='fractal-studio' && s.state==='succeeded');
      if (!site || site.site!=='https://studio.example' || spoke.role!==(action?.ballotMail || action?.publisherMail || (action?.studioMail && ((action.studioMail==='compare-public') || (harborNotice(action.studioMail)) || (sandboxNotice(action.studioMail)) || action.studioMail==='removed-directory' || action.studioMail==='buyer-statement' || action.studioMail==='treedx' || buyerNotice(action.studioMail) || eligibilityNotice(action.studioMail) || sellerHistoryNotice(action.studioMail) || fleetNotice(action.studioMail) || launchNotice(action.studioMail) || billingNotice(action.studioMail) || reviewerNotice(action.studioMail))) || (action?.studioMail && connectionNotice(action.studioMail) && connectionScope(action.studioMail).hub) || (action?.studioMail && packageNotice(action.studioMail) && packageContext(action.studioMail).hub)?'hub':'spoke') ||
          new URL(spoke.origin).hostname!=='127.0.0.1' || spoke.origin===origin) throw Error('Missing isolated private workspace');
      if (managedPin) site.site=spoke.origin;
      spoke.beginInteraction();
    }
    if (action?.dockCondition) {
      const response=await fetch(design+prefix+'/fixtures/dock-condition',{
        method:'POST',headers:{origin:design},body:action.dockCondition,
      });
      if (response.status!==204 || !configureDock(run.state,action.dockCondition))
        throw Error('Feedback condition requires an untouched Studio Workbench session: '+response.status);
    }
    const simulateCapture=action?.dockStep==='report-metadata' || action?.dockEntry==='capture' || action?.dockEntry==='together';
    if (
      simulateCapture || (dock || action?.dockCondition) &&
      /^(unsupported|unavailable|redacted|dock-attachment|expand|preview|dock-preview)$/.test(run.state.mode)
    )
      for (const context of simulateCapture?[live,preview]:[live]) await context.addInitScript({
        content:
          '(() => { const __name = f => f; (' +
          syntheticDisplay.toString() +
          ')(' +
          JSON.stringify(run.state.mode) +
          '); })()',
      });
    let removed = 0;
    // An approval can enter the polling page after the click. Hold the same
    // clock on both sides until the queued response has been measured.
    // Setup and service approval visit an operation before returning to a
    // non-operation destination. Hold automatic redirects until link clicks.
    const operation = path.startsWith('/dashboard/operations/') || action?.vaultStep || action?.verifyRelay || action?.receiptCopy || action?.returnAfterRedeploy ||
      action?.setupChoice==='connect' || action?.setupChoice==='retry' || action?.control?.name==='Review and connect' || action?.control?.name==='Review identity replacement' ||
      !!(action && catalog.screens[action.destination]?.url?.startsWith('/dashboard/operations/'));
    if (operation) record.notes.push('Operation polling held at entry for both documents.');
    // A DNS poll temporarily disables Check DNS now. Entry captures must
    // sample the same instant even when six comparisons take over 10s.
    const dnsEntry = !action && !replay && !discovering && s.page==='app-domains';
    if (dnsEntry) record.notes.push('Domain entry sampled before the first scheduled check.');
    await Promise.all(
      [live, preview].map(async (ctx) => {
        await ctx.addInitScript('window.__name = fn => fn'); // tsx names nested functions in serialized evaluators.
        // Six frames advance 192 ms, before the first poll or automatic continuation.
        if (operation || dnsEntry) {
          await ctx.clock.install({ time: new Date(Date.parse(timestamp) - 60000) });
          await ctx.clock.pauseAt(new Date(timestamp));
        } else await ctx.clock.setFixedTime(new Date(timestamp));
        if (ctx===live && action?.publisherMail==='directory') {
          // The two isolated gateways share a loopback host. Keep the private
          // operator on dashboard requests, outside the public visitor path.
          if (!signedIn || !spoke || spoke.signedIn) throw Error('Wrong directory identities');
          await ctx.addCookies([{name:'platfolio-session',value:handle,domain:new URL(origin).hostname,path:'/dashboard'}]);
          if (!(await ctx.cookies(origin+'/dashboard')).some(c=>c.name==='platfolio-session' && c.value===handle) ||
              (await ctx.cookies(spoke.origin+'/marketplace')).some(c=>c.name==='platfolio-session'))
            throw Error('Public directory inherited private access');
        } else if ((signedIn || action?.hubRelease || action?.integrationOwner) && ctx === live)
          await ctx.addCookies([{ name: 'platfolio-session', value: handle, url: origin }]);
        ctx.on('requestfailed', (request) => {
          const reason = request.failure()?.errorText;
          if (reason && reason !== 'net::ERR_ABORTED')
            observations.add((ctx === live ? 'web' : 'design') + ' ' + request.resourceType() + ' ' + reason);
        });
        await ctx.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (action?.supportConsent && ctx===live && url.href===origin+consentPath && route.request().isNavigationRequest()) {
            const request=route.request();
            if (request.method()==='GET' && supportConsent(run.state))
              return route.fulfill({status:200,contentType:'text/html',body:'<h1>Authorize support worker</h1><p>This local handoff only permits reading reports and writing drafts.</p><form method="post"><button name="next" value="authorize">Authorize</button></form>'});
            if (request.method()==='POST' && request.headers().origin===origin &&
                request.postData()==='next=authorize' && supportConsent(run.state,true))
              return route.fulfill({status:303,headers:{location:origin+agentPath}});
            return route.fulfill({status:403});
          }
          if (action?.addressMail && ctx===live && url.origin===origin && !url.search &&
              ['/fixtures/address-mail','/fixtures/address-mail/confirm'].includes(url.pathname) &&
              route.request().method()==='GET' && route.request().isNavigationRequest()) {
            const message=await addressMail(run.state,url.pathname,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.dependencyVisit==='moved' && ctx===live && url.href===origin+'/fixtures/consumer-moved' &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=migrationMessage(run.state,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.accessStep==='queue' && ctx===live && url.href===origin+'/fixtures/access-requested' &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=requestNotification(run.state,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.accessStep==='notify' && ctx===live && url.href===origin+'/fixtures/access-approved' &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=accessNotification(run.state,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.receiptEvent && ctx===live && url.href===origin+'/fixtures/receipt-event?event='+action.receiptEvent &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=receiptNotice(run.state,action.receiptEvent,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          const activity=action?.decisionNotice??action?.ownerObservation??action?.settingNotice??action?.providerNotice??action?.sourceNotice??action?.sellerNotice;
          if (activity && ctx===live && url.href===origin+'/fixtures/team-activity?event='+activity &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=decisionMail(run.state,activity,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.agentNotice && ctx===live && url.href===origin+'/fixtures/agent-notice?event='+action.agentNotice &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=agentMessage(run.state,action.agentNotice,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.recoveryAlert && ctx===live && url.href===origin+'/fixtures/recovery-alert?event='+action.recoveryAlert &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=recoveryMessage(run.state,action.recoveryAlert,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.notification==='saved-platforms' && ctx===live && url.href===origin+'/fixtures/saved-platforms' &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=savedMarketplace(run.state,'');
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.publisherMail && spoke && ctx===live && url.href===origin+'/fixtures/publisher-mail/'+action.publisherMail &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=publisherMessage(run.state,spoke.run.state,action.publisherMail,spoke.origin);
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.studioMail && spoke && ctx===live && url.href===origin+'/fixtures/studio-mail/'+action.studioMail &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=studioMessage(run.state,spoke.run.state,action.studioMail,spoke.origin);
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.ballotMail && spoke && ctx===live && url.href===origin+'/fixtures/ballot-mail/'+action.ballotMail &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=ballotMessage(run.state,spoke.run.state,action.ballotMail,spoke.origin);
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.backupMail && spoke && ctx===live && url.href===origin+'/fixtures/backup-mail/'+action.backupMail &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=backupMessage(run.state,spoke.run.state,action.backupMail,spoke.origin);
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          if (action?.privateInvitation && spoke && ctx===live && url.href===origin+'/fixtures/invitation-mail' &&
              route.request().isNavigationRequest() && route.request().method()==='GET') {
            const message=invitationMail(run.state,spoke.run.state,spoke.origin);
            return route.fulfill({status:message.status,headers:Object.fromEntries(message.headers),body:await message.text()});
          }
          // Mirror the design middleware's worker on real status reads only.
          // Ordinary GETs, screenshots and other cases never advance a job.
          if (id==='dashboard-operations-checkpoint-workbench-staging-a044b5a1' && action?.checkpointStep==='verify' &&
              url.href===(ctx===live?origin:design+prefix)+'/dashboard/operations/checkpoint-workbench-staging' &&
              route.request().method()==='GET' && route.request().headers().accept==='application/json') {
            if (ctx===live) {
              const job=run.state.backups.jobs.get('checkpoint-workbench-staging');
              if (job?.state!=='verifying' || job.action!=='create_checkpoint' ||
                  job.scope.appId!=='product-engineering-workbench' || job.scope.environment!=='staging')
                observations.add('Unexpected checkpoint poll');
              else advanceCheckpoint(run.state,job.id);
            }
            const response=await route.fetch({maxRedirects:0});
            pollResponses.set(route.request().frame().page(),await response.text());
            return route.fulfill({response});
          }
          if (action?.observeThrough && url.origin === (ctx === live ? origin : design) &&
              route.request().method() === 'GET' && route.request().headers().accept === 'application/json' &&
              url.pathname === (ctx === live ? '' : prefix)+'/dashboard/operations/'+(run.state.change?.operation?.id ?? run.state.change?.plan.id)) {
            if (ctx === live) {
              const change = run.state.change!;
              if (!change.operation || change.operation.planId !== change.plan.id ||
                  !change.approval || change.approval.digest !== change.plan.digest ||
                  change.approval.planId !== change.plan.id || change.plan.blockers.length)
                observations.add('Unapproved operation poll');
              else tick(change, change.operation.id);
            }
            // Chromium discards the response body on the ensuing document reload.
            const response = await route.fetch({maxRedirects:0});
            pollResponses.set(route.request().frame().page(),await response.text());
            return route.fulfill({response});
          }
          if (ctx===live && action?.label==='Pay invoice on Stripe' && route.request().isNavigationRequest() &&
              url.href===origin+'/payments/development') {
            const response=await route.fetch({url:service.apiOrigin+url.pathname,maxRedirects:0});
            return route.fulfill({response});
          }
          if (ctx===live && (action?.launchConsent || action?.cancelLaunchGrant) && route.request().isNavigationRequest()) {
            const consent='/authorize/fractalsynapse/railway';
            if (url.href===service.apiOrigin+consent) return route.continue();
            if (url.href===origin+'/dashboard/teams/fractalsynapse/spokes/new' && route.request().method()==='POST') {
              const response=await route.fetch({maxRedirects:0});
              const headers=response.headers();
              if (response.status()!==303 || headers.location!=='https://provider.example'+consent) {
                observations.add('Unexpected Railway consent redirect '+response.status());
                return route.abort();
              }
              return route.fulfill({response,headers:{...headers,location:service.apiOrigin+consent}});
            }
          }
          if (ctx===live && action?.cancelOnboarding && route.request().isNavigationRequest()) {
            const payment=service.apiOrigin+'/payments/onboard';
            if (url.href===payment) return route.continue();
            if (url.href===origin+'/dashboard/teams/fractalsynapse/seller' && route.request().method()==='POST') {
              const response=await route.fetch({maxRedirects:0});
              const headers=response.headers();
              if (response.status()!==303 || headers.location!=='https://connect.stripe.com/setup/s/onboard') {
                observations.add('Unexpected seller onboarding destination');
                return route.abort();
              }
              return route.fulfill({response,headers:{...headers,location:payment}});
            }
          }
          if (ctx === live && action?.label === 'Continue to Stripe' && route.request().isNavigationRequest()) {
            const payment = '/pay/development-inv-1042';
            if (url.href === service.apiOrigin + payment) return route.continue();
            if (url.origin === origin && route.request().method() === 'POST') {
              // Chromium follows redirects without invoking the route handler again.
              const response = await route.fetch({ maxRedirects: 0 });
              const headers = response.headers();
              if (response.status() !== 303 || headers.location !== 'https://checkout.stripe.com' + payment) {
                observations.add('Unexpected checkout response ' + response.status());
                return route.abort();
              }
              return route.fulfill({response, headers:{...headers,location:service.apiOrigin + payment}});
            }
          }
          // A second, separate run isolates fixture-driven focus, prefill and auto-open
          // from product differences. Never alter the web response or the primary capture.
          if (
            control &&
            ctx === preview &&
            url.origin === design &&
            url.pathname.startsWith(prefix + '/') &&
            route.request().isNavigationRequest() &&
            route.request().frame() === route.request().frame().page().mainFrame()
          ) {
            const response = await route.fetch({ maxRedirects: 0 });
            if (response.status() !== 200 || !response.headers()['content-type']?.includes('text/html'))
              return route.fulfill({ response });
            const body = (await response.text()).replace(/<script>[^]*?<\/script>/g, (script) => {
              if (script.startsWith('<script>/* initial-controls */')) {
                removed++;
                return '';
              }
              return script;
            });
            return route.fulfill({ response, body });
          }
          if (
            replay &&
            dock &&
            ctx === live &&
            url.origin === origin &&
            ['/feedback-handoff', '/embed/support/platfolio/transport'].includes(url.pathname)
          ) {
            const request = route.request();
            const body = request.postDataBuffer();
            const result = await feedback(
              new Request(url, {
                method: request.method(),
                headers: request.headers(),
                ...(body && { body: new Uint8Array(body) }),
              }),
              run.state,
            );
            return route.fulfill({
              status: result.status,
              headers: Object.fromEntries(result.headers),
              body: Buffer.from(await result.arrayBuffer()),
            });
          }
          // The isolated site is HTTP loopback. Supply the redeemed Secure handle
          // only to this request, never to the viewer or to other routes.
          if (ctx === live && url.pathname === '/setup/server-owner' &&
              (url.origin === origin || (action?.studioMail==='owner-invitation' && url.origin===spoke?.origin &&
                route.request().method()==='GET' && route.request().isNavigationRequest() && !url.search))) {
            const response = await route.fetch({
              maxRedirects: 0,
              headers: { ...route.request().headers(), cookie: '__Host-platfolio-server-owner=' + handle },
              maxRetries:0,
            });
            if (action?.ownerEntry==='bootstrap' && route.request().method()==='POST') {
              if (response.status()!==303 || response.headers().location!=='/dashboard/setup' ||
                  !response.headers()['set-cookie']?.includes('__Host-platfolio-server-owner='))
                observations.add('Invalid one-use owner completion '+JSON.stringify({
                  status:response.status(),setup:response.headers().location==='/dashboard/setup',
                  origin:route.request().headers().origin===origin, cleared:response.headers()['set-cookie']?.includes('__Host-platfolio-server-owner='),
                }));
              else {
                // Model the authenticated owner session only after successful
                // completion of the isolated password handoff.
                await live.addCookies([{name:'platfolio-session',value:handle,url:origin}]);
              }
            }
            return route.fulfill({ response });
          }
          if (approved && approvedDesign && url.origin===(ctx===live?approved.origin:approvedDesign.origin))
            return route.continue();
          if (ctx===live && funding && url.origin===funding.origin &&
              (route.request().method()==='GET' || (action?.settlement || action?.creditReturn==='confirmed') && route.request().method()==='POST' &&
                url.pathname===creditPath && route.request().isNavigationRequest()) &&
              (!route.request().isNavigationRequest() || url.pathname===creditPath)) return route.continue();
          if (ctx===live && spoke && url.origin===spoke.origin) return route.continue();
          if ((ctx === live ? origin : design) === url.origin) return route.continue();
          observations.add('Blocked external ' + route.request().resourceType() + ': ' + url.origin);
          return route.abort();
        });
      }),
    );
    const pages = await Promise.all([live.newPage(), preview.newPage()]);
    let [web, nav] = pages as [Page, Page];
    // The real credential form deliberately opens a separate browsing context.
    const disclosure =
      replay && s.url!.endsWith('?credential=owner')
        ? live.waitForEvent('page', { timeout: 15000 })
        : undefined;
    if (replay) {
      // Initialize only the independent top-level web document. The design
      // bridge (link, fetch, form and history rewriting) is never installed.
      await web.addInitScript({
        content: `
        if (window === window.top && location.origin === ${JSON.stringify(origin)}) {
          const initialize = () => { ${initialControls('', s.scenario!, s.url!)} };
          if (document.documentElement) initialize();
          else {
            const observer = new MutationObserver(() => {
              if (document.documentElement) { observer.disconnect(); initialize(); }
            });
            observer.observe(document, { childList:true });
          }
        }`,
      });
    }
    // The design middleware supplies these synthetic handoff parameters itself.
    const query =
      s.scenario === 'connect-feedback'
        ? '?' +
          new URLSearchParams({
            project: 'platfolio',
            origin: 'https://studio.example',
            nonce: '11111111-1111-4111-8111-111111111111',
            frameNonce: '22222222-2222-4222-8222-222222222222',
          })
        : '';
    const reset =
      s.scenario === 'relay-unavailable' &&
      path === '/dashboard/account/password' &&
      s.url!.endsWith('?request=1');
    const reserve = s.scenario === 'report-confirmed';
    const handoff = !!s.gateway || s.scenario === 'edition-sign-in';
    const addresses = [origin + s.url + query, design + prefix + s.url];
    let enrollmentPage:Page|undefined;
    if (handoff) {
      const owner = await preview.newPage();
      owner.on('pageerror', (e) => observations.add('Handoff script: ' + e.message.slice(0, 200)));
      await verifyHandoff(owner, s.scenario!, addresses[1]!, origin + path, destination);
      if (action?.enrollment) enrollmentPage=owner;
      else await owner.close();
      addresses[0] = origin + path;
      addresses[1] = design + prefix + path;
      record.notes.push(
        'Gateway compared on its operator route. Anonymous redirect and app or issuer preview checked separately. No live external comparison.',
      );
    }
    if (action?.settlement || action?.creditReturn || action?.creditIntent || action?.creditDraft || action?.dockEntry || action?.dockStep || action?.control?.frame === 'feedback') {
      if (action?.dockEntry==='evidence') {
        const {archivedSubmission}=await import('../../../fixtures/operations/credits.ts');
        const choice=await fetch(design+prefix+'/events/report-archive',{method:'POST',headers:{origin:design},body:'pf-1047'});
        if (choice.status!==204 || !archivedSubmission(run.state)) throw Error('Missing archived DNS submission '+choice.status);
      }
      const installed = await fetch(design + prefix + '/fixtures/dock', {
        method:'POST', headers:{origin:design}, body:'feedback',
      });
      if (installed.status !== 204) throw Error('Cannot configure matching dock applications');
    }
    const denied=action?.approvedOrigin?pages.map(p=>p.waitForResponse(sessionResponse,{timeout:15000})):undefined;
    const statuses = await Promise.all(
      pages.map(async (p, i) => {
        p.setDefaultTimeout(7000);
        if (action?.creditIntent || action?.creditDraft) observeDraft(p);
        p.on('pageerror', (e) =>
          observations.add((i ? 'design' : 'web') + ' script: ' + e.message.slice(0, 200)),
        );
        if (operation || dnsEntry) paused.add(p);
        // The production page renders these outcomes only after submission.
        // Exercise its actual form, including CSRF and idempotency fields.
        const posted =
          reset || (reserve && !i)
            ? p.waitForResponse(
                (r) =>
                  r.request().isNavigationRequest() &&
                  r.request().method() === 'POST' &&
                  r.url() === (i ? design + prefix : origin) + path,
              )
            : undefined;
        const response = await p.goto(reset && !i ? origin + path : addresses[i]!, {
          timeout: 15000,
          waitUntil: posted ? 'commit' : 'load',
        });
        if (posted) {
          if (!i)
            await p
              .locator(
                reset ? '.account-recovery + form button' : 'form:has(input[name=reviewDigest]) button',
              )
              .first()
              .click();
          const result = await posted;
          await result.finished();
          await p.waitForLoadState('load');
          if (result.status() !== (reset ? 503 : 200))
            observations.add('Unexpected submission status ' + result.status());
          if (reset) addresses[i] = (i ? design + prefix : origin) + path;
          return result.status();
        }
        return response?.status();
      }),
    );
    if (journey) {
      // Use independent Playwright actions on apps/web/dist. No preview
      // initializer, page-input middleware or feedback endpoint interception.
      const { follow } = await import('./reach.ts');
      live.on('response', (response) => {
        if (!response.request().isNavigationRequest()) return;
        const status = response.status();
        record.notes.push('Journey navigation HTTP ' + status);
        const stale=funding && s.scenario==='report-changed' && status===409 && response.url()===funding.origin+creditPath;
        if (status >= 400 && !stale) observations.add('Web journey returned HTTP ' + status);
      });
      live.on('page', (p) =>
        p.on('pageerror', (e) => observations.add('Web popup: ' + e.message.slice(0, 200))),
      );
      web = await follow(web, s, record.steps!, async () => {
        const { dispatch } = await import('../../../fixtures/operations/product.ts');
        const { budget } = run.state.commerce;
        const allocations = Array.from(run.state.priorities.allocations, ([proposalId, credits]) => ({
          proposalId,
          credits,
        }));
        // A second client reconfirms the allocation while the first still has an unsaved draft.
        const response = await dispatch(
          run.state,
          new Request(
            origin +
              '/api/v2/teams/' +
              run.state.commerce.teamId +
              '/projects/' +
              budget.projectId +
              '/ballot',
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'If-Match': '"' + run.state.revision + '"',
                'Idempotency-Key': crypto.randomUUID(),
              },
              body: JSON.stringify({ periodId: budget.periodId, allocations }),
            },
          ),
        );
        if (!response.ok) throw Error('Concurrent ballot save failed ' + response.status);
      });
      pages[0] = web;
      if (prepared()) observations.add('Unexpected state injection during a web journey');
    }
    if (disclosure) {
      web = await disclosure;
      await web.waitForLoadState('load');
      pages[0] = web;
      record.notes.push('Compared the credential document opened by the web form.');
    }
    if (inputs && !prepared()) observations.add('Missing web state inputs');
    if (reserve && !run.state.intents.get('review-dns')?.confirmed) observations.add('Reservation missing');
    if (reset && !run.state.traces.some((t) => t.method === 'POST' && t.status === 503))
      observations.add('Relay failure missing');
    if (statuses[0] !== statuses[1] || statuses.some((n) => !n || n >= 400))
      record.notes.push('HTTP web/design ' + statuses.join('/'));
    if (s.scenario==='job-refund-pf-1048' || s.scenario==='job-refund-pf-1048-fee-pending') {
      for (const page of [web,nav]) {
        const main=page.locator('main');
        const fee=s.scenario.endsWith('fee-pending');
        const note=fee?'Stripe confirmed the customer refund. The marketplace fee is still pending.':
          'Waiting for Stripe to confirm the original refund.';
        if (!await main.getByRole('heading',{name:'Seller refund',exact:true}).isVisible() ||
            !await main.getByText(note,{exact:true}).isVisible() ||
            !await main.getByText('Awaiting confirmation',{exact:true}).isVisible() ||
            !await main.getByText('Unconfirmed',{exact:true}).isVisible() ||
            /launch|Railway/i.test(await main.innerText()) ||
            await main.locator('form,button[name=action]').count() ||
            await main.getByRole('link',{name:'Seller and offers',exact:true}).getAttribute('href')!=='/dashboard/teams/fractalsynapse/seller')
          throw Error('Unexpected seller refund progress, controls or scope');
      }
    }
    if (s.scenario?.startsWith('managed') && statuses.some((status) => status !== 200))
      observations.add('Managed state must reach a successful product document');
    if (ballotStudy && s.scenario==='priorities-edit') {
      await web.getByRole('link',{name:'Team priorities',exact:true}).focus();
      await settledInputs(web,s.scenario);
    }
    const redirect = pages.some((p, i) => p.url() !== addresses[i]);
    if (redirect)
      record.notes.push(
        'Navigation ended at ' +
          pages.map((p, i) => new URL(p.url()).pathname.replace(i ? prefix : '\0', '')).join(' / '),
      );
    if (!control && !handoff) {
      await Promise.all(
        (replay ? pages : [nav]).map(async (p) => {
          await settledInputs(p, s.scenario!);
          if (dock) await feedbackReady(p, s.scenario!);
        }),
      );
    }
    if (await nav.locator('[data-preview-error]').count())
      observations.add('Design reported a missing fixture');
    const missing = run.state.traces.filter((t) => t.issue).map((t) => t.operation);
    if (missing.length) observations.add('Unimplemented web fixture: ' + [...new Set(missing)].join(', '));
    if (s.url === '/docs/launch-private') await Promise.all(pages.map(launchGuideReady));
    const hasMain = await Promise.all(pages.map((p) => p.locator('main').count()));
    if (!hasMain[0] || !hasMain[1])
      observations.add('Missing main landmark on ' + (!hasMain[0] ? 'web' : 'design'));
    await Promise.all(
      pages.map((p) => p.locator('astro-island[client="load"][ssr]').first().waitFor({ state: 'detached' })),
    );
    if (/^store-(hub|spoke)-.*-(managed|active|masked|disabled|inherited)$/.test(s.scenario!)) {
      const id = new URL(s.url!, origin).searchParams.get('manage');
      const pin = run.state.store.pins.find(item => item.id === id);
      if (!id || !pin) throw Error('Missing indexed activation');
      for (const page of pages) {
        const details = page.locator('main details[data-activation]').filter({
          has: page.locator('input[name=package][value="' + pin.package + '"]'),
        });
        const summary = details.locator('summary');
        if (await details.count() !== 1 || await details.getAttribute('data-activation') !== id ||
            !(await details.evaluate(el => el.hasAttribute('open'))))
          throw Error('Incorrect owner management disclosure');
        // Also exercise both state changes through the native control.
        await summary.click();
        await page.waitForURL(url => !url.searchParams.has('manage'));
        if (await details.evaluate(el => el.hasAttribute('open'))) throw Error('Pin remained expanded');
        await summary.click();
        await page.waitForURL(url => url.searchParams.get('manage') === id);
        await details.getByRole('button',{name:pin.state==='disabled'?'Review re-enable':'Review disable',exact:true}).waitFor();
        await summary.blur();
        await page.mouse.move(0,0);
        await page.evaluate(() => window.scrollTo(0,0));
      }
    }
    // Reach the same pre-confirmation state with production controls.
    if (
      !control &&
      ['review-remove-studio-sandbox-confirm', 'review-remove-studio-sandbox-project-name-entered'].includes(
        s.scenario!,
      )
    ) {
      for (const name of ['outsideApps', 'outsideBackups'])
        await web.locator('input[name=' + name + ']').check();
      if (s.scenario!.endsWith('entered')) await web.locator('#remove-target').fill('Studio Sandbox');
      await web.locator('#remove-target').blur();
      await web.evaluate(
        () => document.activeElement instanceof HTMLElement && document.activeElement.blur(),
      );
    }
    if (
      !control &&
      s.scenario!.startsWith('job-export-workbench-staging-') &&
      /(?:checks-complete|cutover-checklist|destination-checklist)$/.test(s.scenario!)
    ) {
      const form = web.locator('#handover-verification');
      await form.locator('[name=images]').check();
      if (!s.scenario!.endsWith('destination-checklist')) {
        await form.locator('[name=data]').check();
        for (const name of ['identity', 'dependencies'])
          await form.locator('select[name=' + name + ']').selectOption('confirmed');
      }
      if (s.scenario!.endsWith('checks-complete')) await form.locator('[name=health]').check();
      await web.evaluate(
        () => document.activeElement instanceof HTMLElement && document.activeElement.blur(),
      );
    }
    // Playwright scrolls the focused control into view. Start both snapshots at
    // the top after the interaction, with the pointer outside the form.
    if (!control && /^(review-remove-studio-sandbox-|job-export-workbench-staging-)/.test(s.scenario!)) {
      await web.mouse.move(0, 0);
      await web.locator('main').evaluate((main) => {
        // In the dock layout the site itself is the scroll container.
        for (let parent: Element | null = main; parent; parent = parent.parentElement)
          if (parent.scrollTop) parent.scrollTo({ top: 0, behavior: 'instant' });
      });
    }
    if (discovering) {
      record.discovery = { web: await inventory(web, ''), design: await inventory(nav, prefix) };
      return record;
    }
    if (action) {
      await Promise.all([settle(web), settle(nav)]);
      if (action.resumeHub) {
        const login='/sign-in?intent=launch-private';
        // Exercise anonymous handling before restoring a previously issued
        // local operator session. Never follow the external issuer redirect.
        const challenge=await fetch(origin+login,{redirect:'manual'});
        const template=await fetch(design+prefix+login,{redirect:'manual'});
        if (signedIn || role!=='hub' || run.state.session.subjectId!=='adrian' ||
            challenge.status!==303 || destination()!=='/dashboard' ||
            !new URL(challenge.headers.get('location')!).pathname.endsWith('/protocol/openid-connect/auth') ||
            template.status!==200 || !(await template.text()).includes('id="kc-form-login"'))
          throw Error('Missing anonymous deployment challenge '+JSON.stringify([challenge.status,destination(),template.status]));
        const response=await fetch(design+prefix+'/fixtures/launch-owner',{method:'POST',headers:{origin:design}});
        if (response.status!==204) throw Error('Missing hub launch owner');
        await live.addCookies([{name:'platfolio-session',value:handle,url:origin}]);
        anonymousChecks.push('issuer:/dashboard','design:kc-form-login','owner:hub:adrian');
      }
      if (action.searchStep==='unavailable' || action.searchStep==='recover') {
        const event=action.searchStep;
        const response=await fetch(design+prefix+'/events/search',{
          method:'POST',headers:{origin:design},body:event,
        });
        if (response.status!==204 || run.state.searchUnavailable!==(event==='recover'))
          throw Error('Unexpected search service state');
        run.state.searchUnavailable=event==='unavailable';
      }
      if (action.revokeMembership) {
        const slug=action.revokeMembership;
        for(const page of [web,nav]) {
          const link=page.getByRole('link',{name:'Design Studio',exact:true});
          if (!await link.isVisible()) throw Error('Team not visible before losing membership');
        }
        const response=await fetch(design+prefix+'/events/revoke-membership',{method:'POST',headers:{origin:design},body:slug});
        if (response.status!==204 || !revokeMembership(run.state,slug)) throw Error('Expected active team member');
      }
      if (action.retainedStep==='summary') {
        const response=await fetch(design+prefix+'/events/stopped-summary',{method:'POST',headers:{origin:design}});
        if (response.status!==204 || !refreshStoppedSummary(run.state)) throw Error('Invalid stopped provider observation');
      }
      if (action.setupChoice==='outage') {
        const response=await fetch(design+prefix+'/events/enrollment-outage',{method:'POST',headers:{origin:design}});
        if (response.status!==204 || !failNextEnrollment(run.state)) throw Error('Invalid marketplace enrollment outage');
      }
      if (action.dependencyVisit && ['pending','verified','recheck','successor'].includes(action.dependencyVisit)) {
        const event=action.dependencyVisit;
        const response=await fetch(design+prefix+'/events/dependency',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !observeDependency(run.state,event)) throw Error('Unexpected dependency observation');
        anonymousChecks.push('observation:'+event);
      }
      if (action.resumeObservation) {
        const event=action.resumeObservation;
        const response=await fetch(design+prefix+'/events/resume',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !observeResume(run.state,event)) throw Error('Unexpected resume observation');
        anonymousChecks.push(id,'resume:'+event);
      }
      if (action.reviewObservation) {
        const event=action.reviewObservation;
        const response=await fetch(design+prefix+'/events/review',{method:'POST',headers:{origin:design},body:event});
        if(response.status!==204 || !observeReview(run.state,event))
          throw Error('Unmatched change review observation '+event);
      }
      if (action.progressEvent || action.watchRemoval==='unavailable' || action.agentStep==='timeout') {
        const event=action.agentStep==='timeout'?'readiness-timeout':action.progressEvent ?? 'inventory-unavailable';
        const response=await fetch(design+prefix+'/events/progress',{
          method:'POST',headers:{origin:design},body:event,
        });
        if (response.status!==204 || !progressObservation(run.state.change,event))
          throw Error('Unexpected operation progress');
      }
      if (action.dnsProbe && !run.state.domains.workspace) {
        // The design middleware observes the provider on its fetch.
        // Deliver the same external observation to the web API fixture.
        if (!observeAppDomain(run.state,action.dnsProbe))
          throw Error('Unexpected application DNS observation');
      }
      if (action.observeThrough==='failed' && !action.agentStep) {
        const response=await fetch(design+prefix+'/events/credential-check',{method:'POST',headers:{origin:design}});
        if (response.status!==204 || !expectCredentialFailure(run.state.change))
          throw Error('Expected an unsubmitted credential renewal');
        anonymousChecks.push('provider:credential-check-failed');
      }
      if (action.accountEvent) {
        const event=action.accountEvent;
        const response=await fetch(design+prefix+'/events/account',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !await observeAccount(run.state,event))
          throw Error('Unexpected account event '+event+' '+response.status);
        anonymousChecks.push('account:'+event);
      }
      if (action.teamEvent) {
        const event=action.teamEvent;
        if (event==='invite-recalled') {
          const delivery=await fetch(design+prefix+'/events/team',{method:'POST',headers:{origin:design},body:'reissue'});
          if (delivery.status!==204 || !reissueInvitation(run.state)) throw Error('Missing pending invitation');
          for (const [page,base,side] of [[web,'','web'],[nav,prefix,'design']] as const) {
            const before=page.url();
            const response=await page.reload({waitUntil:'load'});
            const row=page.locator('main ul.workspace-list > li').filter({has:page.getByText('Fractal Synapse',{exact:true})});
            const link=row.getByRole('link',{name:'Review invitation',exact:true});
            if (response?.status()!==200 || page.url()!==before || !await link.isVisible() ||
                new URL(before).pathname!==base+'/dashboard' || await link.getAttribute('href')!=='/dashboard/invitations?invitationId=missing')
              throw Error('Missing reissued invitation on '+side);
            anonymousChecks.push(side+':invitation:missing');
          }
        }
        if (event==='sandbox-railway' || event==='sandbox-runner') {
          const {inspectProvider}=await import('./sandbox.ts');
          for (const [page,side] of [[web,'web'],[nav,'design']] as const)
            anonymousChecks.push(await inspectProvider(page,side,event));
        }
        const response=await fetch(design+prefix+'/events/team',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !observeTeam(run.state,event)) throw Error('Unexpected team event '+event);
        anonymousChecks.push('team:'+event);
      }
      if (action.serviceEvent) {
        const event=action.serviceEvent;
        if (event==='grant-restored') {
          for (const page of [web,nav]) {
            const before=page.url();
            const link=page.getByRole('link',{name:'Workspace services',exact:true});
            const [result]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
            const denied=await result?.request().redirectedFrom()?.response();
            if (result?.status()!==200 || denied?.status()!==303 || page.url()!==before)
              throw Error('Expired grant did not block the services step');
          }
        }
        const response=await fetch(design+prefix+'/events/workspace-service',{
          method:'POST',headers:{origin:design},body:event,
        });
        if (response.status!==204 || !observeService(run.state,event))
          throw Error('Unexpected managed service observation '+event+' '+response.status);
        anonymousChecks.push('provider:'+event);
      }
      if (action.registryRefusal) {
        const result=await fetch(design+prefix+'/events/treedx-pull',{method:'POST',headers:{origin:design}});
        if (result.status!==204 || !refusePull(run.state)) throw Error('Unexpected TreeDX source');
        anonymousChecks.push('treedx:pull-refused');
      }
      if (action.fieldObservation) {
        const event=action.fieldObservation;
        const response=await fetch(design+prefix+'/events/field-notes',{
          method:'POST',headers:{origin:design},body:event,
        });
        if (response.status!==204 || !observeFieldNotes(run.state,event))
          throw Error('Unexpected Field Notes state');
      }
      if (action.inboxEvent) {
        const response=await fetch(design+prefix+'/events/inbox',{
          method:'POST',headers:{origin:design},body:action.inboxEvent,
        });
        if (response.status!==204 || !notifyRelease(run.state)) throw Error('Unexpected marketplace release delivery');
      }
      if (action.resourceObservation) {
        const task=action.resourceObservation;
        const response=await fetch(design+prefix+'/events/resource-observed',{method:'POST',headers:{origin:design},body:task});
        const {observeResource}=await import('../../../fixtures/operations/providers.ts');
        if (response.status!==204 || !observeResource(run.state,task)) throw Error('Wrong resource evidence '+task+' '+response.status);
        anonymousChecks.push(id,'observed:'+task);
      }
      if (action.feeSettlement) {
        const {refundEvent}=await import('../../../fixtures/operations/commerce.ts');
        const response=await fetch(design+prefix+'/events/refund',{
          method:'POST',headers:{origin:design},body:'fee-reversed',
        });
        if (response.status!==204 || !refundEvent(run.state,'fee-reversed')) throw Error('Fee reversal was rejected');
        anonymousChecks.push(id,'pf-1048:fee-reversed');
      }
      if (action.refundObservation) {
        const response=await fetch(design+prefix+'/events/refund',{
          method:'POST',headers:{origin:design},body:action.refundObservation,
        });
        const {refundEvent}=await import('../../../fixtures/operations/commerce.ts');
        if (response.status!==204 || !refundEvent(run.state,action.refundObservation))
          throw Error('Customer settlement was not recorded on both sides');
      }
      if (action.receiptEvent) {
        const event=action.receiptEvent;
        const response=await fetch(design+prefix+'/events/receipt-event',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !receiveReceipt(run.state,event)) throw Error('Invalid receipt observation '+event);
        anonymousChecks.push(id,'receipt:'+event);
      }
      if (action.supportVisit) {
        const {inspectQueue}=await import('../../../fixtures/operations/triage.ts');
        const event=action.supportVisit;
        const response=await fetch(design+prefix+'/events/support-queue',{method:'POST',headers:{origin:design},body:event});
        const receipt=inspectQueue(run.state,event);
        if (!receipt || response.status!==200 || await response.text()!==receipt) throw Error('Invalid support report '+event);
        anonymousChecks.push(id,receipt);
      }
      if (action.workerEvent) {
        const {observeWorker}=await import('../../../fixtures/operations/triage.ts');
        const event=action.workerEvent;
        const response=await fetch(design+prefix+'/events/support-worker',{method:'POST',headers:{origin:design},body:event});
        const receipt=observeWorker(run.state,event);
        if (!receipt || response.status!==200 || await response.text()!==receipt) throw Error('Invalid worker observation '+event);
        anonymousChecks.push(id,receipt);
      }
      if (action.studioPull==='missing') {
        const {loseStudioImage}=await import('../../../fixtures/operations/recovery.ts');
        const response=await fetch(design+prefix+'/events/studio-image-missing',{method:'POST',headers:{origin:design}});
        if (response.status!==204 || !loseStudioImage(run.state)) throw Error('Expected retained image loss');
      }
      if (action.buildStep) {
        const {observeBuild,buildEvidence,repository,requested,serving}=await import('../../../fixtures/operations/workbench-build.ts');
        anonymousChecks.push(id,repository,requested,serving);
        for (const event of action.buildStep==='expired'?['expired']:action.buildStep==='built'?['authorized','built']:[]) {
          const response=await fetch(design+prefix+'/events/workbench-build',{method:'POST',headers:{origin:design},body:event});
          if (response.status!==204 || !observeBuild(run.state,event)) throw Error('Unexpected Workbench observation '+event);
          anonymousChecks.push(event);
          if (event==='authorized') {
            for (const page of [web,nav]) {
              const before=page.url();
              const read=await page.reload({waitUntil:'load',timeout:5000});
              if (read?.status()!==200 || read.request().redirectedFrom() || read.request().method()!=='GET' ||
                  page.url()!==before || !(await page.locator('main').innerText()).includes('GitHub access expired'))
                throw Error('Reauthorization must not complete the build');
            }
          }
        }
        if (!buildEvidence(run.state,action.buildStep==='expired'?'expired':'built')) throw Error('Unexpected retained build pin');
      }
      if (action.grantLoss) {
        const response=await fetch(design+prefix+'/events/grant-loss',{method:'POST',headers:{origin:design},body:action.grantLoss});
        if (response.status!==204 || !loseGrant(run.state,action.grantLoss)) throw Error('Missing provider grant '+response.status);
        anonymousChecks.push(id,action.grantLoss==='build'?'example-build:0.4.0:failed:0.3.9':action.grantLoss==='github'?'github:expired':'marketplace:revoked');
      }
      if (action.importExpired) {
        const response=await fetch(design+prefix+'/events/github-expired',{method:'POST',headers:{origin:design}});
        if (response.status!==204 || !expireImportGrant(run.state)) throw Error('Missing import grant '+response.status);
        anonymousChecks.push(id,'github:expired');
      }
      if (action.orderEvent) {
        const response=await fetch(design+prefix+'/events/order',{method:'POST',headers:{origin:design},body:action.orderEvent});
        if (response.status!==204 || !queueOrderEvent(run.state,action.orderEvent)) throw Error('Wrong order event '+response.status);
        anonymousChecks.push(id,'order:'+action.orderEvent);
      }
      if (action.control?.record==='starterListing') {
        const response=await fetch(design+prefix+'/events/starter-source',{method:'POST',headers:{origin:design}});
        if (response.status!==204 || !receiveStarter(run.state)) throw Error('Invalid starter source observation '+response.status);
        anonymousChecks.push(id,'starter-source:v0.2.0');
      }
      if (action.decisionNotice || action.ownerObservation || action.settingNotice || action.providerNotice || action.sourceNotice || action.sellerNotice) {
        const event=(action.decisionNotice??action.ownerObservation??action.settingNotice??action.providerNotice??action.sourceNotice??action.sellerNotice)!;
        const response=await fetch(design+prefix+'/events/team-activity',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !receiveActivity(run.state,event)) throw Error('Invalid team activity '+event+' '+response.status);
        anonymousChecks.push(id,'decision:'+event);
      }
      if (action.agentNotice) {
        const event=action.agentNotice;
        const response=await fetch(design+prefix+'/events/agent-notice',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !observeAgent(run.state,event)) throw Error('Invalid agent observation '+event);
        anonymousChecks.push(id,'agent:'+event);
      }
      if (action.recoveryAlert) {
        const event=action.recoveryAlert;
        const response=await fetch(design+prefix+'/events/recovery-alert',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !receiveRecoveryAlert(run.state,event)) throw Error('Invalid recovery observation '+event);
        anonymousChecks.push(id,'recovery:'+event);
      }
      if (action.healthEvent) {
        const event=action.healthEvent;
        const response=await fetch(design+prefix+'/events/health',{
          method:'POST',headers:{origin:design},body:event,
        });
        if (response.status!==204 || !workbenchHealth(run.state,event))
          throw Error('Production observation failed');
      }
      if (action.integrationBrowse && ['private','hub-selection','private-selection'].includes(action.integrationBrowse)) {
        const event=action.integrationBrowse;
        const response=await fetch(design+prefix+'/events/catalog',{method:'POST',headers:{origin:design},body:event});
        if (response.status!==204 || !catalogEvent(run.state,event)) throw Error('Invalid catalog event');
        anonymousChecks.push('catalog:'+event);
      }
      if (action.integrationReview==='history-synced' || action.integrationReview==='official-published' || action.integrationReview==='release-changed') {
        const event=action.integrationReview;
        const response=await fetch(design+prefix+'/events/integration-review',{
          method:'POST',headers:{origin:design},body:event,
        });
        if (response.status!==204 || !receiveReview(run.state,event)) throw Error('Unexpected integration review event');
        anonymousChecks.push('review:'+event);
      }
      if (action.publisherEvent) {
        const event = action.publisherEvent;
        const response = await fetch(design + prefix + '/events/publication', {
          method: 'POST',
          headers: { origin: design },
          body: event,
        });
        if (response.status !== 204 || !publicationEvent(run.state, event))
          throw Error('Publisher event failed');
      }
      if (action.credentialReturn || action.discloseOwner || action.ownerReport || action.workspacePlan==='railway') {
        const {inspectProvider}=await import('./sandbox.ts');
        for (const [page,site,side] of [[web,origin,'web'],[nav,design+prefix,'design']] as const) {
          if (page.url()!==site+s.url || (action.credentialReturn ? !s.url!.endsWith('?credential=owner') :
              action.discloseOwner || action.ownerReport ? s.scenario!=='launch-ready' : sourceID!=='dashboard-teams-fractalsynapse-spokes-studio-sandbox-debb94b6'))
            throw Error('Unexpected starting workspace for provider inspection');
          const auditPage=await page.context().newPage();
          try {
            const response=await auditPage.goto(site+'/dashboard',{waitUntil:'load'});
            if (response?.status()!==200 || auditPage.url()!==site+'/dashboard') throw Error('Missing team dashboard');
            anonymousChecks.push(await inspectProvider(auditPage,side,action.discloseOwner??(action.ownerReport==='runner'?'sandbox-runner':'sandbox-railway'),'internal-platfolio'));
          } finally { await auditPage.close(); }
        }
      }
      if (action.ownerReport) {
        const {recordOwnerReport}=await import('../../../fixtures/operations/launch.ts');
        const response=await fetch(design+prefix+'/events/owner-report',{method:'POST',headers:{origin:design},body:action.ownerReport});
        if (response.status!==204 || !recordOwnerReport(run.state,action.ownerReport))
          throw Error('Expected the authorized owner observation');
      }
      if (action.dnsChoice) {
        const event=choices[action.dnsChoice][2];
        if (event!=='local') {
          const response=await fetch(design+prefix+'/events/dns',{method:'POST',headers:{origin:design},body:event});
          if (response.status!==204 || !observeZone(run.state,event)) throw Error('Unexpected DNS event '+event);
        }
      }
      beginInteraction();
      const change = run.state.change;
      const receipt =
        change?.operation && change.operation.planId === change.plan.id
          ? {
              id: change.plan.id,
              operationId: change.operation.id,
              digest: change.plan.digest,
              changes: change.plan.changes,
            }
          : undefined;
      const reports = action.expectedState === 'feedbackList'
        ? Array.from(run.state.reports.values(), r => ({message:r.message, status:r.status.replaceAll('_', ' ')}))
        : undefined;
      if (action.inspectConnection || action.inspectInstalled) {
        const detail = action.inspectInstalled?'spokePins':action.inspectConnection==='railway'?'pendingRailway':'includedRegistry';
        const step = catalog.screens[id]!.actions!.find(a=>a.expectedState===detail);
        if (!step) throw Error('Missing inspection action');
        const result = await transition(web,nav,prefix,step,receipt,reports,run.state);
        if (!result.passed) throw Error('Inspection failed: '+JSON.stringify(result));
      }
      if (action.accountStep==='unlink') {
        const open=async (page:Page,base:string,side:string)=>{
          await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
          const trigger=page.getByRole('link',{name:'Unlink',exact:true});
          const target=catalog.screens[action.destination]!.url!;
          const start=page.url();
          const dialog=page.getByRole('dialog',{name:'Unlink hub account?',exact:true});
          if (await trigger.getAttribute('href')!==target || await dialog.isVisible()) throw Error('Wrong initial unlink state');
          await trigger.click({timeout:3000});
          const cancel=dialog.getByRole('link',{name:'Cancel',exact:true});
          if (!await cancel.evaluate(a=>a===document.activeElement)) throw Error('Missing safe initial focus');
          await cancel.click({timeout:3000});
          await page.waitForFunction(()=>document.activeElement?.classList.contains('unlink-trigger'),undefined,{timeout:3000});
          if (await dialog.isVisible() || page.url()!==start) throw Error('Unlink cancellation lost the account');
          const [popup]=await Promise.all([page.context().waitForEvent('page',{timeout:5000})
            .catch(()=>{throw Error('Missing new tab '+JSON.stringify([side,page.url(),page.context().pages().map(p=>p.url())]));}),
            trigger.click({modifiers:['Control'],timeout:3000})]);
          await popup.waitForLoadState('load');
          if (popup.url()!==new URL(start).origin+base+target || page.url()!==start) throw Error('Wrong unlink permalink');
          anonymousChecks.push(side+':unlink:cancel:permalink');
          return popup;
        };
        web=await open(web,'','web');
        nav=await open(nav,prefix,'design');
      }
      if (action.studioMail && spoke) {
        const kind=action.studioMail;
        const listing=studioMail[kind].scenario.startsWith('edition-');
        const admin=studioMail[kind].scenario.startsWith('admin-');
        if (!signedIn || spoke.signedIn!==(kind!=='owner-invitation' && kind!=='compare-public')) throw Error('Wrong Studio session identities');
        for (const [page,base,side] of [[web,origin,'web'],[nav,design+prefix,'design']] as const) {
          if (sandboxNotice(kind)) {
            if (page.url()!==base+catalog.screens[sandboxMail[kind].source]!.url ||
                !await page.getByText('Studio Sandbox',{exact:true}).first().isVisible())
              throw Error('Missing Studio Sandbox directory entry');
          } else if (harborNotice(kind)) {
            const orders='/dashboard/teams/harbor-studio/orders';
            if (page.url()!==base+orders || await page.getByRole('heading',{name:'Review purchase',exact:true}).count())
              throw Error('Expected Harbor Studio order history');
            for (const id of ['pf-1042','pf-1051','pf-1059','pf-1062']) {
              const link=page.locator('main a[href="'+orders+'/'+id+'"]');
              if (!await link.isVisible() || await link.innerText()!=='Fulfilled') throw Error('Missing fulfilled order '+id);
            }
          } else if (releaseNotice(kind)) {
            const entry=catalog.screens[releaseMail[kind].source]!;
            const link=kind.startsWith('grant-')?'Buyer coverage':'Manage listing';
            if (page.url()!==base+entry.url || !(kind==='compare-public'
                ? await page.getByRole('button',{name:'Save listing',exact:true}).isVisible()
                : await page.getByRole('link',{name:link,exact:true}).first().isVisible()))
              throw Error('Unexpected publisher source '+page.url());
          } else if (acquisitionNotice(kind)) {
            const start=catalog.screens[acquisitionMail[kind].source]!;
            if (page.url()!==base+start.url) throw Error('Unexpected PF-1048 source');
            if (kind==='field-update') {
              if (!await page.getByRole('link',{name:'Open environment',exact:true}).isVisible() ||
                  await page.getByRole('link',{name:'Open environment',exact:true}).getAttribute('href')!==
                    '/dashboard/teams/product-engineering/apps/field-notes/environments/staging')
                throw Error('Missing running Field Notes image');
            } else if (kind==='field-pins') {
              for (const release of ['0.2.1','0.2.2'])
                if (!await page.getByRole('link',{name:'Field Notes '+release,exact:true}).isVisible())
                  throw Error('Missing acquired version '+release);
            } else if (await page.locator('main .receipt-readiness').getAttribute('data-ready')!=='true')
              throw Error('Missing retained receipt');
          } else if (kind==='team-backups') {
            const staging='/dashboard/teams/product-engineering/apps/workbench/environments/staging';
            const lifecycle=page.getByRole('link',{name:'Lifecycle',exact:true});
            if (page.url()!==base+staging || !await lifecycle.isVisible() ||
                await lifecycle.getAttribute('href')!==staging+'/lifecycle' ||
                !await page.getByRole('button',{name:'Check health',exact:true}).isVisible())
              throw Error('Expected active Workbench staging');
          } else if (kind==='removed-directory') {
            const rows=page.locator('.team-workspaces .spoke-list > li');
            if (page.url()!==base+'/dashboard/teams/fractalsynapse' || await rows.count()!==1 ||
                !(await rows.innerText()).includes('Fractal Studio') ||
                await page.locator('header details.account-menu a[href="/dashboard/administration"]').count() ||
                !await page.getByRole('link',{name:'Launch private workspace',exact:true}).isVisible())
              throw Error('Expected team-only directory after removal');
          } else if (kind==='active-grant') {
            if (page.url()!==base+'/dashboard/teams/product-engineering/settings?agent=access' ||
                !await page.getByRole('heading',{name:'Deployment assistant',exact:true}).isVisible() ||
                await page.locator('[data-region=outcome]').count()) throw Error('Expected active grant before reading receipt');
          } else if (kind==='treedx') {
            if (page.url()!==base+'/dashboard/teams/fractalsynapse' ||
                !await page.getByRole('heading',{name:'Overview',exact:true,level:1}).isVisible() ||
                !await page.getByRole('link',{name:'Publishing',exact:true}).filter({visible:true}).first().isVisible())
              throw Error('Missing Fractal Synapse publishing access');
          } else if (buyerNotice(kind)) {
            const orders='/dashboard/teams/harbor-studio/orders';
            if (page.url()!==base+orders || !await page.getByRole('heading',{name:'Orders',exact:true,level:1}).isVisible() ||
                await page.getByRole('heading',{name:'Review purchase',exact:true}).count() ||
                !await page.locator('main a[href="'+orders+'/pf-1042"]').isVisible())
              throw Error('Expected the original Harbor Studio order history');
          } else if (domainNotice(kind)) {
            const path='/dashboard/teams/product-engineering';
            const scope=page.getByRole('link',{name:'Product Engineering workspace home',exact:true});
            if (page.url()!==base+path || !await scope.isVisible() || await scope.getAttribute('href')!==path ||
                !await page.getByRole('heading',{name:'Overview',exact:true,level:1}).isVisible())
              throw Error('Missing domain owner team on '+side);
          } else if (kind==='owner-invitation' || kind==='buyer-statement' || eligibilityNotice(kind) || sellerHistoryNotice(kind) || fleetNotice(kind) || launchNotice(kind) || billingNotice(kind) || supportNotice(kind) || reviewerNotice(kind)) {
            if (page.url()!==base+'/dashboard' || !await page.getByRole('heading',{name:'Private workspaces',exact:true}).isVisible())
              throw Error('Missing original hub session for reviewer');
          } else if (connectionNotice(kind)) {
            const path='/dashboard/teams/fractalsynapse/connections';
            if (page.url()!==base+path || await connections(page,run.state,path,'hub'))
              throw Error('Expected original hub owner connections');
          } else if (packageNotice(kind)) {
            const {team,hub}=packageContext(kind);
            const path='/dashboard/teams/'+team+'/marketplace?view=installed';
            if (page.url()!==base+path || await installed(page,run.state,path,hub?'hub':'spoke'))
              throw Error('Incorrect installation inventory before notice');
          } else if (kind==='preferences') {
            if (page.url()!==base+studioMail.local.path ||
                !await page.getByRole('link',{name:'Review disabling',exact:true}).isVisible())
              throw Error('Missing Studio sign-in registration');
          } else if (admin) {
            if (page.url()!==base+(kind==='verified'?studioMail.verified.path:studioMail.checked.path) ||
                !await page.getByRole('link',{name:kind==='verified'?'Edit backup policy':'View recovery',exact:true}).isVisible() ||
                await page.locator('[data-region=outcome]').count()) throw Error('Wrong operator source');
          } else if (kind==='workbench' || kind==='publisher-directory' || kind==='publication') {
            if (page.url()!==base+'/dashboard/teams/product-engineering/publishing' ||
                !await page.getByRole('heading',{name:'Publishing',level:1,exact:true}).isVisible() ||
                await page.getByRole('link',{name:'Manage listing',exact:true}).count()!==4)
              throw Error('Expected the original Product Engineering publishing queue');
          } else if (listing) {
            if (page.url()!==base+studioMail.retired.path || !await page.getByText('Published',{exact:true}).first().isVisible() ||
                !await page.getByRole('link',{name:'Listing visibility',exact:true}).isVisible() ||
                await page.getByRole('link',{name:'View delivery record',exact:true}).count()!==3)
              throw Error('Expected active Field Notes listing');
          } else if (page.url()!==base+studioMail.initial.path || await page.locator('.registry-key-row').count()!==1 ||
              !await page.getByRole('link',{name:'Review rotation',exact:true}).isVisible() ||
              !(await page.locator('.registry-key-row').innerText()).includes('workbench/web'))
            throw Error('Expected included registry with active Workbench key');
          const mail=await page.goto(base+'/fixtures/studio-mail/'+kind,{waitUntil:'load'});
          if (kind==='field-update' && !await page.getByText(
              run.state.editions.receipts.find(r=>r.id==='field-021')!.pin.images![0]!.digest,{exact:true}).isVisible())
            throw Error('Missing verified Field Notes image on update notice');
          const link=page.getByRole('link',{name:studioMail[kind].label,exact:true});
          if (mail?.status()!==200 || mail.request().redirectedFrom() ||
              !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
              !await page.getByRole('heading',{name:sandboxNotice(kind)?'Fractal Synapse · Sandbox DNS':harborNotice(kind)?'Harbor Studio · Order archive':releaseNotice(kind)?'Product Engineering · Release desk':acquisitionNotice(kind)?'Product Engineering · Field Notes':kind==='publication'?'Product Engineering · Publishing candidate':kind==='team-backups'?'Product Engineering · Backups':kind==='removed-directory'?'Fractal Synapse · Hub administrator':kind==='publisher-directory'?'Fractal Synapse · Studio publisher':kind==='workbench'?'Product Engineering · Workbench':kind==='active-grant'?'Product Engineering · Agent access':kind==='treedx'?'Fractal Synapse · TreeDX':kind==='buyer-statement'?'Harbor Studio · Owner statement':buyerNotice(kind)?'Harbor Studio · Purchase review':eligibilityNotice(kind)?'Hub · Before team membership':sellerHistoryNotice(kind)?'Fractal Synapse · Seller history':fleetNotice(kind)?'Fractal Synapse · Server activity':launchNotice(kind)?'Fractal Synapse · Studio Sandbox':billingNotice(kind)?statement(kind).heading:supportNotice(kind)?'Fractal Synapse · Studio support':domainNotice(kind)?domainContext(kind).heading:kind==='owner-invitation'?'Fractal Studio · Owner setup':kind==='pairing'?'Hub · Marketplace access':reviewerNotice(kind)?'Hub · Integration reviews':connectionNotice(kind)?connectionScope(kind).heading:packageNotice(kind)?packageContext(kind).heading:kind==='preferences'?'Fractal Studio · Account':admin?'Fractal Studio · Administration':listing?'Product Engineering · Field Notes':'Product Engineering · registry.studio.example',exact:true}).isVisible() ||
              await link.count()!==1 || await link.evaluate(a=>(a as HTMLAnchorElement).href)!==(side==='web'?spoke.origin:base)+studioMail[kind].path)
            throw Error('Invalid Studio notification on '+side);
          if (kind==='compare-public' && side==='web') {
            if (!(await live.cookies(base)).some(c=>c.name==='platfolio-session' && c.value===handle))
              throw Error('Missing authenticated draft owner');
            await live.clearCookies({name:'platfolio-session',path:'/'});
            if ((await live.cookies(spoke.origin+studioMail[kind].path)).some(c=>c.name==='platfolio-session'))
              throw Error('Public listing inherited the publisher session');
          }
          anonymousChecks.push(side+':studio:'+kind);
        }
      }
      if (action.ballotMail && spoke) {
        const kind=action.ballotMail;
        if (!signedIn || spoke.signedIn===publicNotice(kind)) throw Error('Wrong owner or public proposal session');
        for (const [page,base,side] of [[web,origin,'web'],[nav,design+prefix,'design']] as const) {
          if (ownerLink(kind) ? page.url()!==base+'/dashboard' || await page.getByText(ownerLedger(kind).name,{exact:true}).count()>0 :
              merger(kind)?page.url()!==base+ballotMail['before-merge'].path ||
                !await page.getByText('Keep DNS verification status · 4',{exact:true}).isVisible() ||
                !await page.getByText('Harbor Studio · 137 team credits available',{exact:true}).isVisible():
              page.url()!==base+teamPriorities+(savedLink(kind)?'?saved=1':'') || !await page.getByRole('button',{name:'Save team ballot',exact:true}).isVisible())
            throw Error('Missing owner ballot');
          const mail=await page.goto(base+'/fixtures/ballot-mail/'+kind,{waitUntil:'load'});
          const link=page.getByRole('link',{name:ballotMail[kind].label,exact:true});
          if (mail?.status()!==200 || mail.request().redirectedFrom() ||
              !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
              !await page.getByRole('heading',{name:ownerLedger(kind).name+' · Platfolio priorities',exact:true}).isVisible() ||
              (publicNotice(kind) && !await page.getByText(proposalNotice(kind),{exact:true}).isVisible()) ||
              await link.count()!==1 || await link.evaluate(a=>(a as HTMLAnchorElement).href)!==(side==='web'?spoke.origin:base)+ballotMail[kind].path)
            throw Error('Invalid ballot notification on '+side);
          // Public notices open as a visitor. Both listeners run on the same
          // loopback host, so the browser otherwise sends the owner's cookie
          // to the public gateway even on its separate port.
          if (publicNotice(kind) && side==='web') {
            if (!(await live.cookies(base)).some(c=>c.name==='platfolio-session' && c.value===handle))
              throw Error('Missing private owner session before opening notice');
            await live.clearCookies({name:'platfolio-session',path:'/'});
            if ((await live.cookies(spoke.origin+ballotMail[kind].path)).some(c=>c.name==='platfolio-session'))
              throw Error('Public proposal inherited the ballot owner session');
          }
          anonymousChecks.push(side+':ballot:'+kind);
        }
      }
      if (action.publisherMail && spoke) {
        const kind=action.publisherMail;
        if (run.state.installation.role!=='spoke' || spoke.signedIn!==(kind!=='directory') || !signedIn ||
            spoke.run.state.installation.role!=='hub') throw Error('Missing publisher session');
        for (const [page,base,side] of [[web,origin,'web'],[nav,design+prefix,'design']] as const) {
          if (kind==='directory') {
            if (page.url()!==base+'/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies?discover=1' ||
                await page.getByRole('link',{name:'Review access request',exact:true}).count()!==2 ||
                !await page.getByRole('button',{name:'Find services',exact:true}).isVisible())
              throw Error('Wrong service discovery scope');
          } else if (kind==='connections') {
            if (page.url()!==base+'/dashboard/teams/product-engineering/connections' ||
                !await page.getByRole('link',{name:'Open marketplace connection',exact:true}).isVisible())
              throw Error('Missing private marketplace connection');
          } else if (kind==='issuer' || kind==='personal') {
            if (page.url()!==base+'/dashboard/administration?view=sign-in' ||
                !await page.getByRole('link',{name:'Review disabling',exact:true}).isVisible() ||
                !await page.getByRole('link',{name:'Open account sign-in methods',exact:true}).isVisible())
              throw Error('Missing enabled Studio issuer');
          } else if (page.url()!==base+'/dashboard/teams/product-engineering/publishing' ||
              await page.getByRole('link',{name:'Manage listing',exact:true}).count()!==4)
            throw Error('Missing source publisher listings');
          const mail=await page.goto(base+'/fixtures/publisher-mail/'+kind,{waitUntil:'load'});
          if (kind==='directory' && side==='web') {
            // Operator activity renews a host-wide cookie. Isolate the anonymous
            // handoff after renewal, retaining the original dashboard session.
            await live.clearCookies({name:'platfolio-session',path:'/'});
            if (!(await live.cookies(origin+'/dashboard')).some(c=>c.name==='platfolio-session' && c.value===handle) ||
                (await live.cookies(spoke.origin+hubPath(kind))).some(c=>c.name==='platfolio-session'))
              throw Error('Directory session was not isolated after renewal');
          }
          const link=page.getByRole('link',{name:publisherMail[kind].label,exact:true});
          if (mail?.status()!==200 || mail.request().redirectedFrom() ||
              !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
              !await page.getByRole('heading',{name:'Fractal Synapse · Platfolio Hub',exact:true}).isVisible() ||
              await link.count()!==1 || await link.evaluate(a=>(a as HTMLAnchorElement).href)!==(side==='web'?spoke.origin:base)+hubPath(kind))
            throw Error('Invalid publisher message on '+side);
          anonymousChecks.push(side+':publisher:'+kind);
        }
      }
      if ((action.privateInvitation || action.backupMail) && spoke) {
        const kind=action.backupMail;
        if (run.state.installation.role!=='hub' || spoke.run.state.installation.role!=='spoke' ||
            !spoke.signedIn || !signedIn || run.state.session.verifiedPrimaryEmail!==spoke.run.state.session.verifiedPrimaryEmail)
          throw Error('Missing independent private session');
        for (const [page,base,side] of [[web,origin,'web'],[nav,design+prefix,'design']] as const) {
          if (page.url()!==base+'/dashboard' ||
              !await page.getByRole('heading',{name:'Private workspaces',exact:true}).isVisible())
            throw Error('Missing source hub dashboard');
          const mail=await page.goto(base+(kind?'/fixtures/backup-mail/'+kind:'/fixtures/invitation-mail'),{waitUntil:'load'});
          const link=page.getByRole('link',{name:action.control!.name,exact:true});
          if (mail?.status()!==200 || mail.request().redirectedFrom() ||
              !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
              !await page.getByRole('heading',{name:kind?'Fractal Studio backup coverage':'Fractal Studio',exact:true}).isVisible() ||
              await link.count()!==1 || await link.evaluate(a=>(a as HTMLAnchorElement).href)!==(side==='web'?spoke.origin:base)+catalog.screens[action.destination]!.url)
            throw Error('Invalid private invitation message on '+side);
          anonymousChecks.push(side+':fractal-studio:'+(kind?'backup:'+kind:'workbench'));
        }
      }
      if (managedPin && spoke)
        anonymousChecks.push(...await reviewOnSpoke(web,nav,prefix,managedPin,spoke.run.state));
      if (action.receiptEvent==='login') {
        if (!signedIn || role!=='spoke' || !run.state.editions.loginRequested || run.state.writes.size)
          throw Error('Missing private receipt invitation');
        const {receiptSession}=await import('./receipt-session.ts');
        record.transition=await receiptSession(web,nav,prefix,destination);
        if (run.state.writes.size) throw Error('Receipt changed on login');
        return record;
      }
      if (action.reporterInvitation) {
        const w=run.state;
        if (!signedIn || w.scenario!=='domains-before' || w.installation.id!=='studio' ||
            w.session.installationId!==w.installation.id || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
            !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner') || w.writes.size)
          throw Error('Missing Studio reporter context');
        const checkHost=async()=>{
          for (const [p,base] of [[web,origin],[nav,design+prefix]] as const)
            if (p.url()!==base+projectPath || !await p.getByRole('button',{name:'Feedback',exact:true}).isVisible() ||
                await p.locator('[data-dock-app=feedback]').isVisible()) throw Error('Operator page changed during reporter handoff');
        };
        await checkHost();
        const {externalReporter}=await import('./external-reporter.ts');
        record.transition=await externalReporter(live,preview,design,false,true);
        await checkHost();
        return record;
      }
      if (action.reporterConsent) {
        const {externalReporter}=await import('./external-reporter.ts');
        record.transition=await externalReporter(live,preview,design,action.reporterConsent==='grant');
        return record;
      }
      if (approved && approvedDesign && denied) {
        const base='/preview/'+approved.run.id+'/'+projectEntry;
        const response=await fetch(approvedDesign.origin+base+'/fixtures/dock',{
          method:'POST',headers:{origin:approvedDesign.origin},body:'feedback',
        });
        if (response.status!==204) throw Error('Cannot configure project dock');
        const [a,b]=await Promise.all([openApproved(web,approved.origin,denied[0]!),
          openApproved(nav,approvedDesign.origin+base,denied[1]!)]);
        record.transition=await transition(a,b,base,action,undefined,undefined,approved.run.state,undefined,id,
          ['rejected:403','product-engineering',projectEntry,'new-session:200']);
        return record;
      }
      const paid=action.paidInvoice || action.settlement==='reverse';
      if (funding && paid) {
        const {paidReview}=await import('../../../fixtures/operations/report-settlement.ts');
        const history=await fetch(design+prefix+'/events/paid-review',{method:'POST',headers:{origin:design},body:'pf-1047'});
        if (history.status!==204 || !paidReview(funding.run.state) || run.state.intents.size)
          throw Error('Missing paid invoice and allocated free credits '+history.status);
      }
      if (funding && (action.settlement || action.creditReturn)) {
        const stale=action.creditReturn==='stale';
        const amount=action.settlement==='one'?1:3;
        if (!stale) for (const p of [web,nav])
          await p.frameLocator('[data-dock-app=feedback]').getByRole('spinbutton').fill(String(amount));
        const [a,b]=await Promise.all([openFunding(web,funding.origin,'',amount,stale,stale,paid),openFunding(nav,design,prefix,amount,stale,stale,paid)]);
        pendingFunding(funding.run.state,amount,stale,paid);
        const from=stale?id:amount===1?'review-one-feedback-credit':paid?'review-paid-feedback-credits':'priority-credits-feedback-pf-1047-credit-review-team-credits-draft-d4a44b50';
        const decision=entries[from]!.actions![0]!;
        funding.beginInteraction();
        const proof=await transition(a,b,prefix,decision,undefined,undefined,stale?run.state:funding.run.state,undefined,from);
        const receiptID=action.settlement?Object.keys(entries).find(k=>entries[k]?.scenario==='report-confirmed'):sourceID;
        if (!proof.passed || !receiptID || decision.destination!==receiptID || proof.destinationAudit?.matches.join()!==receiptID)
          throw Error('Unproven credit receipt '+JSON.stringify(proof));
        if (stale) pendingFunding(funding.run.state,3,true);
        await Promise.all([a.close(),b.close()]);
        anonymousChecks.push(id,from,receiptID,'pf-1047',stale?'unallocated':'reserved:'+amount);
        if (action.settlement) {
          const {reopenReport}=await import('./funding.ts');
          const {settleReport,outcomes,allocation,ledgerHistory}=await import('../../../fixtures/operations/report-settlement.ts');
          const event=action.settlement;
          const refresh=async()=>Promise.all([reopenReport(web,'','confirmed'),reopenReport(nav,prefix,'confirmed')]);
          if (amount===3) await refresh();
          if (outcomes[event][0]==='tracking') await refresh();
          if (event==='dock' || event==='close' || event==='dockCount') {
            const {toggleReservation}=await import('./funding.ts');
            await Promise.all([toggleReservation(web),toggleReservation(nav)]);
            if (event==='close') await refresh();
          }
          anonymousChecks.push(sourceID);
          const history=allocation(event)?ledgerHistory[event]:[event];
          for (const step of history) {
            const response=await fetch(design+prefix+'/events/report-settlement',{method:'POST',headers:{origin:design},body:step});
            const balance=settleReport(run.state,funding.run.state,step);
            if (!balance || response.status!==200 || await response.text()!==balance) throw Error('Wrong settlement '+step);
            anonymousChecks.push(step,balance);
            if (step!==event) await Promise.all([reopenReport(web,'',step,funding.origin),reopenReport(nav,prefix,step,design)]);
          }
        }
      }
      if (funding && action.creditRequest) {
        if (s.scenario==='report-question' || s.scenario==='report-clarification') {
          const record=run.state.reports.get('pf-1047');
          if (record?.status!=='clarification_needed' || record.priorityCredits || action.creditRequest!==3 ||
              run.state.messages.get('pf-1047')?.[0]?.authorKind!=='maintainer') throw Error('Wrong clarification context');
          for (const page of [web,nav]) {
            const frame=page.frameLocator('[data-dock-app=feedback]');
            const amount=frame.getByRole('spinbutton');
            if (await amount.inputValue()!=='1' || !await frame.getByRole('button',{name:'Send reply',exact:true}).isVisible() ||
                await frame.locator('[data-feedback-list] article > p').first().innerText()!=='clarification needed')
              throw Error('Expected the unanswered PF-1047 thread before review');
            await amount.fill('3');
          }
        }
        const preset=action.label==='Open credit review';
        const stale=s.scenario==='report-changed';
        [web,nav]=await Promise.all([openFunding(web,funding.origin,'',action.creditRequest,preset,stale,paid),
          openFunding(nav,design,prefix,action.creditRequest,preset,stale,paid)]);
        pendingFunding(funding.run.state,action.creditRequest,stale,paid);
        anonymousChecks.push(s.scenario!,'pf-1047',String(action.creditRequest),paid?'paid:50':stale?'stale':'pending');
      }
      if (action.destination === 'project-credits-billing' && action.label === 'Manage priority credits') {
        const { changeCreditReview } = await import('../../../fixtures/operations/project-credit-subscription.ts');
        const response = await fetch(design + prefix + '/events/project-credit-review', {
          method: 'POST', headers: { origin: design }, body: 'directory',
        });
        if (response.status !== 204 || !changeCreditReview(run.state, 'directory')) throw Error('Missing the project credit programs');
      }
      if (sourceID.startsWith('project-credits-')) {
        const target = catalog.screens[action.destination];
        const targetUrl = target?.url ? new URL(target.url, origin) : undefined;
        const units = targetUrl?.searchParams.get('quantity');
        if (action.control?.name === 'Review subscription' && units) {
          await Promise.all([web, nav].map(page => page.getByLabel('Monthly paid credits', { exact: true }).fill(units)));
        }
        const { changeCreditReview, observeProjectInvoice } = await import('../../../fixtures/operations/project-credit-subscription.ts');
        if (action.destination === 'project-credits-paused' || action.destination === 'project-credits-expired') {
          const event = action.destination === 'project-credits-paused' ? 'pause' : 'expire';
          const response = await fetch(design + prefix + '/events/project-credit-review', { method: 'POST', headers: { origin: design }, body: event });
          if (response.status !== 204 || !changeCreditReview(run.state, event)) throw Error('Missing the reviewed credit quote');
        }
        if (action.control?.name === 'Check payment status') {
          const project = s.url!.split('/projects/')[1]?.split('/')[0] ?? '';
          const response = await fetch(design + prefix + '/events/project-credit-payment', { method: 'POST', headers: { origin: design }, body: project });
          if (response.status !== 204 || !observeProjectInvoice(run.state, project)) throw Error('Missing the exact open project invoice');
        }
      }
      record.transition = await transition(web, nav, prefix, action, receipt, reports, spoke?.run.state ?? run.state,
        explain ? join(output, 'details', action.destination + '.entry.json') : undefined, sourceID, anonymousChecks, enrollmentPage);
      if (action.creditIntent) pendingFunding(funding!.run.state,3,false);
      if (action.creditIntent==='stale') {
        const {invalidateCreditReview}=await import('../../../fixtures/operations/credits.ts');
        const expired=await fetch(design+prefix+'/events/credit-review-expired',{method:'POST',headers:{origin:design},body:'review-dns'});
        if (expired.status!==204 || !invalidateCreditReview(run.state,funding!.run.state))
          throw Error('Failed to invalidate the outstanding PF-1047 review');
        pendingFunding(funding!.run.state,3,true);
        record.transition={...record.transition,visited:['pf-1047','review-dns:3','expired','unreserved:150']};
      }
      for (const trace of run.state.traces)
        if (trace.issue) observations.add('Unimplemented web interaction: ' + trace.issue);
      return record;
    }
    for (const theme of themes)
      for (const width of widths) {
        results.push(await sample(web, nav, prefix, id, width, theme));
        // Exercise interactive parity without submitting forms or leaving the local site.
        if (
          width === 1440 &&
          theme === 'light' &&
          ['home', 'dashboard', 'workspace-overview', 'invitations', 'team-overview'].includes(s.page)
        ) {
          const controls = pages.map((p) => p.locator('details.theme-control summary').first());
          if ((await Promise.all(controls.map((c) => c.isVisible()))).every(Boolean)) {
            await Promise.all(controls.map((c) => c.click()));
            results.push(await sample(web, nav, prefix, id, width, theme, 'theme-menu'));
            await Promise.all(controls.map((c) => c.click()));
          }
        }
      }
    if (stagingStudy && s.scenario === 'commerce-development-contributor') {
      const { stagingPresentation } = await import('./staging-presentation.ts');
      const series = await stagingPresentation(nav, prefix, settle, true);
      if (series.length !== results.length) throw Error('Unexpected contributor matrix');
      results.forEach((result, i) => Object.assign(result, { previous: series[i] }));
    }
    if (Boolean(s.resultActivityTeam) !== Boolean(expectedOutcome))
      throw Error('Result record and required activity journey disagree');
    // A receipt must be discoverable on the ordinary authenticated gateway.
    // Independently reopen the verified result via the operator's activity.
    if (s.resultActivityTeam && control === !!s.parity && !journey && !replay) {
      const team = s.resultActivityTeam;
      if (!/^[a-z0-9-]+$/.test(team)) throw Error('Invalid result team');
      const target = origin + s.url;
      const receipt = web.locator('[data-region=outcome]');
      for (const page of [web, nav]) {
        const outcome = page.locator('[data-region=outcome]');
        await outcome.waitFor();
        if ((await outcome.innerText()).trim() !== expectedOutcome)
          throw Error('Missing verified result at entry');
      }
      await web.setViewportSize({ width: 1440, height: 950 });
      await web.emulateMedia({ colorScheme: 'light' });
      const activity = await web.goto(origin + '/dashboard/teams/' + team + '/activity');
      if (activity?.status() !== 200 || (await receipt.count()))
        throw Error('Outcome leaked or activity unavailable');
      const [filtered] = await Promise.all([
        web.waitForResponse(
          (r) => r.request().isNavigationRequest() && new URL(r.url()).searchParams.get('type') === 'action',
        ),
        web.locator('form[aria-label="Activity filters"] select[name=type]').selectOption('action'),
      ]);
      if (filtered.status() !== 200) throw Error('Activity filter unavailable');
      await web.waitForURL((url) => url.searchParams.get('type') === 'action');
      if (await receipt.count()) throw Error('Outcome leaked onto filtered activity');
      record.steps!.push('Filter completed actions');
      const link = web.locator('main tbody a[href="' + s.url + '"]');
      const href = await link.getAttribute('href');
      if (!href || new URL(href, origin).href !== target) throw Error('Incorrect activity destination');
      const [response] = await Promise.all([
        web.waitForResponse((r) => r.request().isNavigationRequest() && r.url() === target),
        link.click(),
      ]);
      if (response.status() !== 200) throw Error('Result unavailable from activity');
      await web.waitForURL(target, { waitUntil: 'load' });
      await web.locator('astro-island[client="load"][ssr]').first().waitFor({ state: 'detached' });
      await receipt.waitFor();
      if ((await receipt.innerText()).trim() !== expectedOutcome)
        throw Error('Wrong result on return from activity');
      if (run.state.traces.some((t) => t.issue)) throw Error('Missing operation on return from activity');
      await web.mouse.move(0, 0);
      record.steps!.push('Open verified result from ' + team + ' activity');
      for (const theme of themes)
        for (const width of widths) results.push(await sample(web, nav, prefix, id, width, theme, 'receipt'));
    }
    // The managed repair also needs a usable worker key. A filled field alone
    // cannot prove the real client can seal and confirm a replacement.
    if (journey && id === 'managed-app-hosting-repair') {
      for (const [button, state] of [
        ['Check token', 'token-review'],
        ['Save replacement token', 'token-saved'],
      ] as const) {
        await Promise.all(
          pages.map(async (page) => {
            await page.setViewportSize({ width: 1440, height: 950 });
            // The previous matrix ended with compact dark media. Restore
            // the same initial OS preference before the next document loads.
            await page.emulateMedia({ colorScheme: 'light' });
            await page.getByRole('button', { name: button, exact: true }).click();
            if (state === 'token-review')
              await page.getByRole('button', { name: 'Save replacement token', exact: true }).waitFor();
            else await page.locator('main').filter({ hasText: 'Verified' }).waitFor();
            await page.waitForLoadState('load');
            await page.locator('astro-island[client="load"][ssr]').first().waitFor({ state: 'detached' });
            await page.mouse.move(0, 0);
          }),
        );
        record.steps!.push(button);
        for (const theme of themes)
          for (const width of widths) results.push(await sample(web, nav, prefix, id, width, theme, state));
      }
      if (
        !run.state.access.byTeam
          .get('product-engineering')
          ?.some((c) => c.id === 'railway' && c.status === 'verified') ||
        run.state.access.reviews.size
      )
        throw Error('Unconfirmed Railway replacement');
    }
    // Preserve both raw matrices. A named fixture exception earns a separate
    // proof only after the ordinary gateway has completed the indexed task.
    if (journey && s.parity?.exception && results.some(changed)) {
      const { isolate } = await import('./reach.ts');
      await isolate(nav, s.parity.exception);
      record.steps!.push('Isolate ' + s.parity.exception);
      for (const theme of themes)
        for (const width of widths)
          results.push(await sample(web, nav, prefix, id, width, theme, 'isolated'));
    }
    if (statuses[0] === statuses[1] && statuses[0] && statuses[0] >= 400 && statuses[0] < 500)
      record.notes.push('Both builds returned the same blocker status.');
    if ((replay || journey) && run.state.traces.some((t) => t.issue))
      observations.add('State replay used an unsupported operation');
    if (control && removed !== 1) observations.add('Could not isolate exactly one preview initializer');
    const drift = results.some(changed);
    record.status = observations.size
      ? 'unverified'
      : statuses.some((n) => !n || (n >= 500 && !(reset && n === 503))) ||
          statuses[0] !== statuses[1] ||
          redirect
        ? 'routing'
        : proposed && !replay && !control && !journey
          ? 'proposed'
          : drift &&
              !replay &&
              !control &&
              !journey &&
              notes.some((note) => !note.startsWith('Operation polling'))
            ? 'seeded'
            : drift
              ? 'different'
              : handoff
                ? 'handoff'
                : 'match';
    return { ...record, role, statuses, mode };
  } catch (error) {
    for (const ctx of [live, preview]) {
      const page = ctx.pages()[0];
      if (page && !page.isClosed()) {
        const alert = await page
          .locator('main [role=alert]')
          .first()
          .textContent({ timeout: 300 })
          .catch(() => undefined);
        if (alert) observations.add((ctx === live ? 'web' : 'design') + ' alert · ' + alert.slice(0, 150));
      }
    }
    observations.add(String(error).replaceAll(prefix, '').split('\n')[0]!.slice(0, 250));
    return record;
  } finally {
    try {
      const trace = await fetch(design + prefix + '/trace');
      if (!trace.ok) throw Error('Missing fixture trace');
      const traces=[...run.state.traces,...(funding?.run.state.traces??[]),...(spoke?.run.state.traces??[])];
      if (spoke?.run.state.traces.some(t=>t.issue)) observations.add('Unimplemented spoke operation');
      record.contracts.web = signatures(traces);
      record.contracts.design = signatures((await trace.json()).http);
    } catch (error) {
      observations.add(String(error));
    }
    record.errors.push(...observations);
    await Promise.all([live.close(), preview.close()]);
    approvedDesign?.stop();
    projectLane?.stop();
    fundingLane?.stop();
    spokeLane?.stop();
    await fetch(design + prefix + '/reset', { method: 'POST', headers: { origin: design } }).catch(() => {});
  }
}

const jobs = control
  ? screens.filter(([id]) => needsControl(id))
  : journey
    ? screens.filter(([id]) => needsJourney(id) && original(id).results.some(changed))
    : replay
      ? screens.filter(([id]) => original(id).results.some(changed))
      : screens;
if (!jobs.length) process.exit(0);
const total = jobs.length;
for (const dir of ['inventory', 'actions', 'images', 'details', 'screens', 'controls', 'states', 'journeys'])
  mkdirSync(join(output, dir), { recursive: true });
const design = await start('design/nav/dist/server/entry.mjs', undefined, '/viewer');
// Reusing partially painted tiles can round the same antialiased border
// differently after hydration. Repaint both surfaces and keep exact RGBA checks.
const browser = await chromium.launch({ args: ['--disable-partial-raster'] }).catch((e) => {
  design.stop();
  throw e;
});
let keycloak: Awaited<ReturnType<typeof issuer>> | undefined;
let count = 0;

try {
  if (jobs.some(([, s]) => catalog.pages[s.page]?.identity || identityTarget(s))) keycloak = await issuer();
  await Promise.all(
    Array.from({ length: Math.min(6, total) }, async () => {
      const service = await lane();
      try {
        for (let item = jobs.shift(); item; item = jobs.shift()) {
          if (actions) {
            const rows = [];
            const tasks:Action[]=probing ? JSON.parse(readFileSync(join(output,'links.json'),'utf8'))[item[0]]
              : catalog.screens[item[0]]?.actions ?? [];
            for (const action of tasks) {
              if (probing && (!action.exactLink || action.control?.role!=='link' || action.kind!=='open' ||
                  Object.keys(action).sort().join()!=='control,destination,exactLink,kind,label'))
                throw Error('Not a link candidate');
              const result = await runCase(browser, service, design.origin, item, action);
              rows.push({
                action,
                errors: result.errors,
                contracts: result.contracts,
                result: result.transition,
              });
            }
            writeFileSync(join(output, probing?'probes':'actions', item[0] + '.json'), JSON.stringify(rows, null, 2));
            if (++count % 50 === 0 || count === total) console.log('UI actions', count, '/', total);
            continue;
          }
          const result = await runCase(browser, service, design.origin, item);
          writeFileSync(
            join(
              output,
              discovering
                ? 'inventory'
                : control
                  ? 'controls'
                  : journey
                    ? 'journeys'
                    : replay
                      ? 'states'
                      : 'screens',
              result.id + '.json',
            ),
            JSON.stringify(result, null, 2),
          );
          if (++count % 25 === 0 || count === total)
            console.log(
              control ? 'UI control' : journey ? 'UI journey' : replay ? 'UI states' : 'UI parity',
              count,
              '/',
              total,
            );
        }
      } finally {
        service.stop();
      }
    }),
  );
} finally {
  keycloak?.close();
  await browser.close();
  design.stop();
}
