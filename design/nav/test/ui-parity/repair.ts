import {teamScopeMoves,uploadSettings} from '../../../viewer/catalog/team-scope-migrations.ts';
import {componentCell,compareComponents} from './components.ts';
import {withState} from './evidence.ts';
import {assess} from './isolation.ts';
import {reportMoves} from '../../../viewer/catalog/report-migrations.ts';
import {accessMoves} from '../../../viewer/catalog/access-migrations.ts';
import {scopeMoves} from '../../../viewer/catalog/scope-migrations.ts';
import {launchMoves} from '../../../viewer/catalog/launch-migrations.ts';
import {dnsMoves} from '../../../viewer/catalog/dns.ts';
import {historyMoves} from '../../../viewer/catalog/history-migrations.ts';
import {subscriptionMoves,subscriptionScreens} from '../../../viewer/catalog/subscription-migrations.ts';
import {recordedConfirmations,table} from './verify-report.ts';
import {identityMoves} from '../../../viewer/catalog/identity-migrations.ts';
import { localMoves, configurationScreens, configurationInventories } from '../../../viewer/catalog/local-migrations.ts';
import { workspaceMoves } from '../../../viewer/catalog/workspace-migrations.ts';
import { isDeepStrictEqual } from 'node:util';
import { marketMoves, newMarketScreens } from '../../../viewer/catalog/marketplace-migrations.ts';
import { approvedMigration } from '../../../viewer/catalog/ballot-migrations.ts';
// Compare an affected catalog slice against a preserved full run. This command
// never changes the reference, the full report or any transition definitions.
import { execute, isolatedCapture, supportsIsolation } from './network.ts';
import { identityTarget } from '../../../viewer/catalog/targets.ts';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { catalog } from '../../../viewer/catalog/index.ts';
import type { Quality } from './quality.ts';
import { gaps } from './gaps.ts';
import { accepted, diagnosis, type readiness } from './readiness.ts';
import { inputs } from './evidence.ts';
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string', default: 'test-results/ui-parity' },
    out: { type: 'string', default: 'test-results/ui-repair' },
    workflow: { type: 'string' },
    destination: { type: 'string' },
    label: { type: 'string' },
    state: { type: 'string', multiple: true },
    page: { type: 'string' },
    screen: { type: 'string', multiple: true },
    recorded: { type: 'boolean' },
    explain: { type: 'boolean' },
    full: { type: 'string' },
  },
});
const [kind] = positionals;
if (!kind || !['accessibility', 'matrix', 'presentation', 'actions', 'inventory'].includes(kind))
  throw Error('Specify accessibility, matrix, presentation, actions or inventory');
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const before: ReturnType<typeof readiness> = read(join(values.from, 'report.json')).viewer;
const priorConfirmed=kind==='actions'?recordedConfirmations(before,table(values.from,'actions.csv')):new Set<object>();
for (const id of values.screen ?? []) if (!Object.hasOwn(catalog.screens,id)) throw Error('Unknown screen '+id);
const ids = Object.keys(catalog.screens).filter(
  (id) =>
    (!values.screen || values.screen.includes(id)) &&
    (!values.destination || catalog.screens[id]!.actions?.some((a) => a.destination === values.destination)) &&
    (!values.label || catalog.screens[id]!.actions?.some((a) => a.label === values.label)) &&
    (!values.state || values.state.includes(catalog.screens[id]!.state)) &&
    (!values.page || catalog.screens[id]!.page === values.page) &&
    (!values.workflow || catalog.workflows[values.workflow]?.screens.includes(id)) &&
    (kind !== 'accessibility' || before.screens[id]!.issues),
);
if (!ids.length) throw Error('No matching screens');
const out = values.out;
if (existsSync(join(out, 'report.json'))) throw Error('Use a separate directory for focused measurements');
const signature = inputs();
if (values.full) {
  if (kind !== 'actions' || values.recorded)
    throw Error('Use --full with actions for a preserved full verification');
  const manifest = read(join(values.full, 'run.json'));
  if (manifest.signature !== signature || !ids.every((id) => manifest.ids.includes(id)))
    throw Error('Stale full run');
  mkdirSync(out, { recursive: true });
} else if (!values.recorded) {
  mkdirSync(out, { recursive: true });
  const isolate = supportsIsolation();
  function capture(phase:string[], selection:string[]) {
    const args=['exec','tsx','design/nav/test/ui-parity/browser.ts',out,...phase];
    if (!isolate) return execute([...args,...selection]);
    const issuer = new Set(selection.filter(id=>{
      const s=catalog.screens[id]!;
      return catalog.pages[s.page]?.identity || identityTarget(s);
    }));
    isolatedCapture(args,selection,issuer);
  }
  if (values.explain && kind !== 'matrix') {
    if (kind !== 'actions') throw Error('Explain applies only to actions and matrix');
    const targets = new Set(ids.flatMap(id=>catalog.screens[id]!.actions!.map(a=>a.destination)));
    capture(['--explain'],[...targets]);
  }
  capture([
    ...(kind === 'accessibility' || kind === 'matrix' || kind==='presentation' ? [] : ['--'+kind]),
    ...(values.explain ? ['--explain'] : []),
  ],ids);
  if (kind==='presentation')
    for(const phase of ['--controls','--journeys','--states']) capture([phase],ids);
  if (signature !== inputs()) throw Error('Inputs changed during measurement');
  writeFileSync(join(out, 'selection.json'), JSON.stringify({ ids, kind, signature }));
} else if (JSON.stringify({ ids, kind, signature }) !== JSON.stringify(read(join(out, 'selection.json'))))
  throw Error('Selection or source changed');
const confirmed = new Map<string, string[]>();
const migrations:unknown[]=[];
const progress: Record<string, string[]> = {};
const results: Record<string, string[]> = {};
const mark = (key: string, id: string) => {
  (results[key] ??= []).push(id);
};
const approved = read('design/ui-approved.json').cells;
const componentReference = read('design/ui-components.json');
for (const id of ids) {
  if (kind === 'accessibility' || kind === 'matrix' || kind==='presentation') {
    if (kind==='presentation') {
      const screen=catalog.screens[id]!;
      const evaluation=assess(screen,withState(out,id,screen.parity?.journey));
      if (!['entry','fixture'].includes(evaluation.disposition))
        mark(evaluation.verdict+' '+evaluation.explanation,id);
    }
    const row = read(join(out, 'screens', id + '.json'));
    for (const error of row.errors) mark(error, id);
    for (const width of [1440, 768, 360])
      for (const theme of ['light', 'dark']) {
        const key = id + '/' + width + '/' + theme;
        const cells = row.results.filter(
          (r: { width: number; theme: string; state: string }) =>
            r.width === width && r.theme === theme && r.state === 'entry',
        );
        if (cells.length !== 1 || !cells[0].audit) {
          mark('missing', key);
          continue;
        }
        if (kind === 'matrix' && (cells[0].changed !== 0 || Object.keys(cells[0].counts).length))
          mark('unequal paired entry', key);
        if (kind === 'matrix' && catalog.screens[id]!.resultActivityTeam) {
          const receipts = row.results.filter((r: { width: number; theme: string; state: string }) =>
            r.width===width && r.theme===theme && r.state==='receipt');
          if (receipts.length!==1 || receipts[0].changed !== 0 || Object.keys(receipts[0].counts).length)
            mark('missing or unequal activity return', key);
        }
        const audit = cells[0].audit;
        for (const side of ['design', 'web'])
          for (const problem of (audit[side] as Quality).problems) mark(problem, key + '/' + side);
        const expected=componentReference.profiles[componentReference.cells[key]];
        if (!expected) mark('missing component reference',key);
        else {
          const changes=compareComponents({[key]:expected},{[key]:componentCell(audit)})[key];
          if (changes) mark('changed component state',key+' '+JSON.stringify(changes));
        }
        if (!approved[key]) { mark('missing approval',key); continue; }
        for (const field of ['semantics', 'pixels'])
          if (audit[field] !== approved[key][field]) mark(field, key);
      }
  } else if (kind === 'inventory') {
    const row = read(join(out, 'inventory', id + '.json'));
    if (!row.discovery || row.errors.length) {
      mark(row.errors[0] ?? 'missing inventory', id);
      process.exitCode = 1;
    }
  } else if (kind === 'actions') {
    const edges: (typeof before.screens)[string]['actions'] = read(
      join(values.full ?? out, 'actions', id + '.json'),
    );
    if (JSON.stringify(edges.map((e) => e.action)) !== JSON.stringify(catalog.screens[id]!.actions))
      throw Error('Action inventory changed ' + id);
    confirmed.set(
      id,
      edges.filter(accepted).map((e) => e.action.destination),
    );
    const key = (e: (typeof edges)[number]) =>
      JSON.stringify([e.action.kind, e.action.label, e.action.destination]);
    const original=before.screens[id]?.actions;
    // This member arrival was added after the 1,094-screen run. Never let
    // a later report lose it or the earlier owner screen.
    const memberArrival=id==='workbench-production-invited-member' && !Object.hasOwn(before.screens,id) &&
      before.summary.screens<=1094 && before.summary.screens===Object.keys(before.screens).length &&
      before.screens['dashboard-teams-fractalsynapse-apps-workbench-environments-production-invitation-accepted-9c66c04b']?.actions.length;
    const receiptArrival=id==='acquisitions-field-notes-023' && !Object.hasOwn(before.screens,id) &&
      before.summary.screens<=1095 && before.summary.screens===Object.keys(before.screens).length &&
      before.screens['dashboard-teams-product-engineering-marketplace-acquisitions-7b530e9b']?.actions.length;
    const restored=id==='workbench-staging-restored-lifecycle' && !Object.hasOwn(before.screens,id) &&
      before.summary.screens<=1096 && before.summary.screens===Object.keys(before.screens).length &&
      before.screens['dashboard-operations-restore-workbench-staging-verified-38a27421']?.actions.some(e=>e.action.destination===
        'dashboard-teams-product-engineering-apps-workbench-environments-staging-lifecycle-checkpoint-saved-745432fb');
    // The post-removal owner arrival first appears at 1,098. Both the
    // original receipt and the administrator's overview must still exist.
    const removedOwner=id==='studio-sandbox-removed-team-overview' && !Object.hasOwn(before.screens,id) &&
      before.summary.screens<=1097 && before.summary.screens===Object.keys(before.screens).length &&
      before.screens['dashboard-operations-remove-studio-sandbox-verified-f5dd5e3b']?.actions.some(e=>
        e.action.destination==='dashboard-changes-remove-studio-sandbox-3e07d9b6') &&
      before.screens['dashboard-teams-fractalsynapse-workspace-retired-9a00d2cb']?.actions.some(e=>
        e.action.destination==='dashboard-administration-hub-ed3ec7f5');
    const secondaryReview=dnsMoves.get('dashboard-teams-workspace-apps-starter-web-environments-staging-domains-provider-switch-39e0b792/Review managed DNS');
    const newSecondary=id==='secondary-dns-delegation' && !Object.hasOwn(before.screens,id) &&
      secondaryReview?.destination==='secondary-dns-review' &&
      catalog.screens[secondaryReview.destination]?.actions?.some(a=>a.dnsChoice==='secondary-review' && a.destination===id) &&
      before.screens['dashboard-teams-workspace-apps-starter-web-environments-staging-domains-provider-switch-39e0b792']?.actions.some(e=>isDeepStrictEqual(secondaryReview.previous,e.action) && !accepted(e));
    const newHistory=newSecondary || [...dnsMoves,...historyMoves,...scopeMoves,...launchMoves,...teamScopeMoves].some(([key,move])=>(move.destination===id ||
      id===uploadSettings.destination && key===uploadSettings.source+'/Review operation' &&
        catalog.screens[uploadSettings.source]?.actions?.some(a=>a.label===uploadSettings.label && a.destination===id && a.recoveryLink)) &&
      !Object.hasOwn(before.screens,id) && before.screens[key.split('/')[0]!]?.actions.some(e=>isDeepStrictEqual(e.action,move.previous) && !accepted(e)));
    const firstPull='dashboard-teams-product-engineering-apps-studio-web-environments-staging-deployments-cold-redeploy-9c1f4c2-b31ada02';
    const repeatReview=id==='studio-web-staging-repeat-pull' && !Object.hasOwn(before.screens,id) &&
      before.summary.screens===1130 && Object.keys(before.screens).length===1130 &&
      before.screens[firstPull]?.actions.some(e=>e.action.label==='Environment overview' && priorConfirmed.has(e)) &&
      catalog.screens[firstPull]?.actions?.some(a=>a.studioPull==='again' && a.destination===id) &&
      edges.length===1 && edges[0]?.action.destination===firstPull && edges[0].action.exactLink;
    // The paid review adds a funding history without replacing the original
    // three-credit request, confirmation, or receipt.
    const thread='embed-support-platfolio-feedback-pf-1047-4e13caa5';
    const standard='priority-credits-feedback-pf-1047-credit-review-team-credits-draft-d4a44b50';
    const confirmation='priority-credits-feedback-pf-1047-credit-review-team-credits-draft-confirmed-7d001fe5';
    const paidReview=id==='review-paid-feedback-credits' && !Object.hasOwn(before.screens,id) &&
      before.summary.screens===1131 && Object.keys(before.screens).length===1131 &&
      before.screens[thread]?.actions.some(e=>e.action.creditRequest===3 && e.action.destination===standard && priorConfirmed.has(e)) &&
      before.screens[standard]?.actions.some(e=>e.action.destination===confirmation && priorConfirmed.has(e)) &&
      catalog.screens[thread]?.actions?.some(a=>a.destination===standard && a.creditRequest===3 && !a.paidInvoice) &&
      catalog.screens[thread]?.actions?.some(a=>a.destination===id && a.creditRequest===3 && a.paidInvoice) &&
      catalog.screens[id]?.scenario==='report-review-paid' && catalog.screens[id]?.url===catalog.screens[standard]?.url &&
      edges.length===1 && edges[0]?.action.destination===confirmation &&
      isDeepStrictEqual(edges[0].action,before.screens[standard]?.actions[0]?.action);
    if(!original && !paidReview && !repeatReview && !newHistory && !removedOwner && !restored && !receiptArrival && !memberArrival && !subscriptionScreens.has(id) && !newMarketScreens.has(id) && !configurationScreens.has(id) && !configurationInventories.has(id)) throw Error('No original inventory for '+id);
    const previous = new Map((original??[]).map((edge) => [key(edge), edge]));
    for (const edge of edges) {
      let priorKey=key(edge);
      const move=localMoves.get(id+'/'+edge.action.label) ?? marketMoves.get(id+'/'+edge.action.label) ?? workspaceMoves.get(id+'/'+edge.action.label) ?? launchMoves.get(id+'/'+edge.action.label) ?? accessMoves.get(id+'/'+edge.action.label) ?? reportMoves.get(id+'/'+edge.action.label) ?? teamScopeMoves.get(id+'/'+edge.action.label) ?? scopeMoves.get(id+'/'+edge.action.label) ?? dnsMoves.get(id+'/'+edge.action.label) ?? historyMoves.get(id+'/'+edge.action.label) ?? subscriptionMoves.get(id+'/'+edge.action.label) ?? identityMoves.get(id+'/'+edge.action.label);
      if(edge.action.previousDestination && !previous.has(priorKey)){
        if(!move || move.destination!==edge.action.destination || move.previous.destination!==edge.action.previousDestination)
          throw Error('Unexpected migrated destination '+id);
        priorKey=JSON.stringify([move.previous.kind,move.previous.label,move.previous.destination]);
        const prior=previous.get(priorKey);
        const original=localMoves.get(id+'/'+edge.action.label)?.original;
        if(!prior || priorConfirmed.has(prior) || accepted(prior) || !(isDeepStrictEqual(move.previous,prior.action) ||
            original && isDeepStrictEqual(original,prior.action)))
          throw Error('Unexpected prior action '+id+' '+priorKey);
        migrations.push({id,previous:prior,replacement:edge,confirmed:accepted(edge)});
      }
      const from=edge.action.migratedFrom;
      if (from && !previous.has(priorKey)) {
        priorKey=JSON.stringify([from.kind,from.label,from.destination]);
        const prior=previous.get(priorKey);
        if (!prior || priorConfirmed.has(prior) || accepted(prior) || !approvedMigration(id,edge.action,prior.action))
          throw Error('Unauthorized action migration '+id);
        migrations.push({id,previous:prior,replacement:edge,confirmed:accepted(edge)});
      }
      const old = previous.get(priorKey);
      const change = old
        ? priorConfirmed.has(old)
          ? accepted(edge)
            ? 'retained'
            : 'regressed'
          : accepted(edge)
            ? 'repaired'
            : 'outstanding'
        : accepted(edge)
          ? 'new confirmed'
          : 'new unconfirmed';
      (progress[change] ??= []).push(id + ' · ' + key(edge) + ' · ' + diagnosis(edge));
      previous.delete(priorKey);
    }
    if (previous.size)
      throw Error('Lost original actions ' + id + ': ' + Array.from(previous.keys()).join(', '));
    for (const edge of edges) {
      mark(diagnosis(edge), id + ' · ' + edge.action.label);
      if (!accepted(edge)) process.exitCode = 1;
    }
  }
}
if (kind === 'actions') {
  if (migrations.length) writeFileSync(join(out,'migrations.json'),JSON.stringify(migrations,null,2));
  const graphs = [];
  for (const [workflow,w] of Object.entries(catalog.workflows)) {
    if (values.workflow && values.workflow !== workflow) continue;
    if (!w.screens.every(key => confirmed.has(key))) continue;
    const index = gaps(w.entry, w.screens, key => catalog.screens[key]!.actions!.map(a => a.destination));
    const clicks = gaps(w.entry, w.screens, key => confirmed.get(key)!);
    const graph = {
      workflow, entry:w.entry, disconnected:index.missing, unreachable:clicks.missing,
      requiredEntries:index.roots, unverifiedEntries:clicks.roots,
      blocked:w.screens.filter(key=>!clicks.missing.includes(key)).flatMap(source =>
        catalog.screens[source]!.actions!.filter(a=>clicks.missing.includes(a.destination))
          .map(({label,destination}) => ({source,label,destination}))),
    };
    graphs.push(graph);
    if (values.workflow) writeFileSync(join(out,'workflow.json'), JSON.stringify(graph,null,2));
    console.log('Workflow', workflow, 'index gaps', graph.disconnected.length,
      'minimum missing links', index.roots.length,
      'unreachable by verified actions', graph.unreachable.length, 'of', w.screens.length);
    if (graph.unreachable.length) process.exitCode = 1;
  }
  if (graphs.length) writeFileSync(join(out,'graphs.json'), JSON.stringify(graphs,null,2));
  writeFileSync(join(out, 'progress.json'), JSON.stringify(progress, null, 2));
  for (const [key, items] of Object.entries(progress)) console.log(key, items.length);
}
writeFileSync(join(out, 'diagnosis.json'), JSON.stringify(results, null, 2));
console.log(kind, ids.length, 'screens');
for (const [key, rows] of Object.entries(results)) {
  console.log(key, rows.length, rows[0]);
  if (kind === 'matrix' || kind==='presentation' || (kind === 'accessibility' && key !== 'semantics')) process.exitCode = 1;
}
