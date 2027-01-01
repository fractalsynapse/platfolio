// Group missing bindings by task, including the controls offered by both
// browsers. Diagnostic only. No discovery observation can pass an action.
import {execute,isolatedCapture,supportsIsolation} from './network.ts';
import {inputs} from './evidence.ts';
import type {Action} from './transitions.ts';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { referenceSiblings, entryQueue, matchActions, missingChanges, leads, type Lead, bridges, gaps, pairedLinks } from './gaps.ts';
import { catalog } from '../../../viewer/catalog/index.ts';
import type { Inventory } from './inventory.ts';
import { accepted, diagnosis, type readiness } from './readiness.ts';

const { values } = parseArgs({
  options: {
    graphs: { type: 'boolean' },
    queue: { type: 'string' },
    outcomes: { type:'boolean' },
    selected: { type: 'boolean' },
    paths: { type: 'boolean' },
    focused: { type: 'string', multiple:true },
    bridges: { type: 'boolean' },
    branches: { type: 'boolean' },
    siblings: {type:'string'},
    probe: { type:'string' },
    inventory: { type: 'string' },
    actions: { type: 'string' },
    label: { type: 'string' },
    kind: { type: 'string' },
    screen: { type: 'string' },
    page: { type: 'string' },
    workflow: { type: 'string' },
    destination: { type: 'string' },
    partial: { type: 'boolean' },
    reason: { type: 'string' },
  },
});
if(values.probe && (!values.branches || values.paths || values.graphs || existsSync(values.probe)))
  throw Error('Use --branches with a new probe directory');
if(values.siblings && !values.graphs) throw Error('--siblings requires --graphs');
if(values.queue && !values.graphs) throw Error('--queue requires --graphs');
const focused=new Map<string,string>();
for(const dir of values.focused??[]) {
  const selection=JSON.parse(readFileSync(join(dir,'selection.json'),'utf8'));
  if(selection.kind!=='actions' || !selection.ids?.length) throw Error('Expected focused actions in '+dir);
  for(const id of selection.ids) {
    if(!catalog.screens[id] || focused.has(id)) throw Error('Unknown or overlapping focused screen '+id);
    focused.set(id,join(dir,'actions',id+'.json'));
  }
}
if (values.graphs || values.paths || values.branches || values.bridges) {
  if (values.workflow && !catalog.workflows[values.workflow]) throw Error('Unknown workflow');
  const report: {viewer: ReturnType<typeof readiness>; screens:{id:string; probe:boolean; workflows:string[]}[]}|undefined=
    values.graphs && values.actions ? JSON.parse(readFileSync(join(values.actions,'report.json'),'utf8')):undefined;
  if (values.graphs && !report?.viewer) throw Error('Missing original workflow report');
  const previous=report?.viewer;
  const pending:Parameters<typeof entryQueue>[0]=[];
  const totals={workflows:0,memberships:0,unreachableMemberships:0,requiredGroups:0,improved:0,regained:0,addedUnreachable:0,lost:0,removed:0,disconnected:0,unreachable:0};
  if (previous) for (const id of Object.keys(previous.workflows))
    if (!catalog.workflows[id]) throw Error('Lost workflow '+id);
  const pairs=new Map<string,{web:Inventory;design:Inventory}>();
  const edges=new Map<string,string[]>();
  const coverage={screens:0,focusedScreens:0,actions:0,confirmed:0,failed:0,uncaptured:0,stale:0};
  for (const [id,s] of Object.entries(catalog.screens)) {
    if (!values.actions) throw Error('Supply --actions <browser action report>');
    const local=focused.get(id);
    const rows:Edge[]=JSON.parse(readFileSync(local??join(values.actions,'actions',id+'.json'),'utf8'));
    if (values.paths || values.branches) {
      if (!values.inventory) throw Error('Supply --inventory <paired inventory>');
      const item=JSON.parse(readFileSync(join(values.inventory,'inventory',id+'.json'),'utf8'));
      if (item.id!==id || !item.discovery || item.errors.length) throw Error('Missing paired inventory for '+id);
      pairs.set(id,item.discovery);
    }
    const matched=matchActions(s.actions!,rows);
    const confirmed:string[]=[];
    coverage.screens++;
    coverage.focusedScreens+=Number(!!local);
    coverage.stale+=matched.stale;
    for(const row of matched.rows) {
      coverage.actions++;
      if(!row) coverage.uncaptured++;
      else if(!accepted(row)) coverage.failed++;
      else {
        coverage.confirmed++;
        confirmed.push(row.action.destination);
      }
    }
    edges.set(id,confirmed);
  }
  const requested=new Map<string,Set<string>>();
  const linksBySource:Record<string,Action[]>={};
  const cache=new Map<string,Lead[]>();
  function neighbors(key:string) {
    if (!cache.has(key)) {
      const {web,design}=pairs.get(key)!;
      const steps:Lead[]=edges.get(key)!.map(target=>({target}));
      for (const target of new Set(web.controls.flatMap(c=>c.targets))) {
        if (!pairs.has(target) || catalog.screens[target]?.url===catalog.screens[key]?.url) continue;
        for (const c of pairedLinks(web.controls,design.controls,target)) {
          steps.push({target,candidate:{name:c.name,region:c.region,...(c.menu && {menu:c.menu}),states:c.targets.length}});
        }
      }
      cache.set(key,steps);
    }
    return cache.get(key)!;
  }
  for (const [id,w] of Object.entries(catalog.workflows)) {
    if (values.workflow && values.workflow!==id) continue;
    if (previous) {
      const prior=previous.workflows[id];
      if(!prior) throw Error('Missing previous workflow '+id);
      const index=gaps(w.entry,w.screens,key=>catalog.screens[key]!.actions!.map(a=>a.destination));
      const clicked=gaps(w.entry,w.screens,key=>edges.get(key)!);
      const members=report!.screens.filter(row=>!row.probe && row.workflows.includes(id)).map(row=>row.id);
      if(new Set(members).size!==prior.screens) throw Error('Incomplete original workflow '+id);
      const removed=members.filter(key=>!w.screens.includes(key));
      const regained=prior.unreachable.filter(key=>w.screens.includes(key) && !clicked.missing.includes(key));
      const {lost,addedUnreachable}=missingChanges(members,prior.unreachable,clicked.missing);
      totals.addedUnreachable+=addedUnreachable.length;
      totals.workflows++;
      totals.memberships+=w.screens.length;
      totals.unreachableMemberships+=clicked.missing.length;
      totals.requiredGroups+=clicked.roots.length;
      pending.push({workflow:id,roots:clicked.roots,reachable:w.screens.filter(key=>!clicked.missing.includes(key))});
      if (regained.length) totals.improved++;
      totals.regained+=regained.length;
      totals.lost+=lost.length;
      totals.removed+=removed.length;
      totals.disconnected+=Number(index.missing.length>0);
      totals.unreachable+=Number(clicked.missing.length>0);
      console.log(JSON.stringify({workflow:id,entry:w.entry,screens:w.screens.length,removed,
        disconnected:index.missing.length,unreachable:clicked.missing.length,regained,lost,addedUnreachable,
        requiredEntries:index.roots,unverifiedEntries:clicked.roots}));
      if(lost.length || addedUnreachable.length || removed.length) process.exitCode=1;
      continue;
    }
    if (values.paths || values.branches) {
      const graph=gaps(w.entry,w.screens,key=>edges.get(key)!);
      const reachable=w.screens.filter(s=>!graph.missing.includes(s));
      if (values.paths) {
        const suggestions=leads(reachable,neighbors);
        for (const target of graph.roots.flat()) {
          if (values.destination && values.destination!==target) continue;
          console.log(JSON.stringify({workflow:id,target,suggestion:suggestions.get(target)??null}));
        }
        continue;
      }
      for (const group of graph.roots) for (const target of group) {
        if (values.destination && values.destination!==target) continue;
        const to=catalog.screens[target]!;
        const links=reachable.flatMap(source=>{
          const from=catalog.screens[source]!;
          const pair=pairs.get(source)!;
          return pairedLinks(pair.web.controls,pair.design.controls,target).map(control=>({
            source,scenario:from.scenario,name:control.name,region:control.region,menu:control.menu,
            sameAddress:from.url===to.url,alternatives:control.targets.filter(k=>k!==target),
          }));
        });
        if (values.probe) for (const item of links) {
          if (item.sameAddress || !to.url || !to.url.startsWith('/') || to.url.startsWith('//')) continue;
          const key=JSON.stringify([item.source,target,item.name,item.region,item.menu]);
          if (!requested.has(key)) requested.set(key,new Set());
          requested.get(key)!.add(id);
          const tasks=linksBySource[item.source]??=[];
          const control={role:'link' as const,name:item.name,...(item.menu && {menu:item.menu}),...(item.region && {region:item.region})};
          if (!tasks.some(a=>catalog.screens[a.destination]?.url===to.url && JSON.stringify(a.control)===JSON.stringify(control)))
            tasks.push({label:item.name,control,kind:'open',exactLink:true,destination:target});
        }
        console.log(id,target,to.scenario,to.url,links.length,'paired links',JSON.stringify(links));
      }
      continue;
    }
    for (const path of bridges(w.entry,w.screens,key=>edges.get(key)!))
      console.log(id,path.join(' → '));
  }
  // Diagnostic only. Never write to actions/ or promote a guessed destination.
  if (values.probe) {
    const out=values.probe;
    const signature=inputs();
    const selection=Object.keys(linksBySource);
    if (!selection.length) throw Error('No paired links to probe');
    mkdirSync(join(out,'probes'),{recursive:true});
    writeFileSync(join(out,'links.json'),JSON.stringify(linksBySource,null,2),{flag:'wx'});
    const args=['exec','tsx','design/nav/test/ui-parity/browser.ts',out,'--probe-links'];
    if (supportsIsolation()) isolatedCapture(args,selection,new Set());
    else execute([...args,...selection]);
    if (signature!==inputs()) throw Error('Inputs changed while probing links');
    const suggestions=[], siblings=[];
    for(const source of selection) {
      const rows:Edge[]=JSON.parse(readFileSync(join(out,'probes',source+'.json'),'utf8'));
      for(const row of rows) {
        const matches=row.result?.destinationAudit?.matches;
        if (row.errors.length || row.result?.differences!==0 || matches?.length!==1) continue;
        const destination=matches[0]!;
        if (catalog.screens[destination]?.url!==catalog.screens[row.action.destination]?.url) continue;
        const control=row.action.control!;
        const workflows=requested.get(JSON.stringify([source,destination,control.name,control.region,control.menu]));
        if (!workflows) {
          siblings.push({source,requested:row.action.destination,observed:destination,control});
          continue;
        }
        const action={...row.action,destination};
        // A sibling may be requested independently. A failed probe still
        // requires a new authored replay and cannot certify this edge.
        suggestions.push({source,action,workflows:[...workflows]});
      }
    }
    writeFileSync(join(out,'suggestions.json'),JSON.stringify({signature,suggestions,siblings},null,2)+'\n');
    console.error('Link candidates for review (not acceptance): '+suggestions.length);
  }
  if (previous) {
    console.error('Action diagnostics across catalog (mixed captures, not a fresh gate) · '+JSON.stringify(coverage));
    if(coverage.stale || coverage.uncaptured) process.exitCode=1;
  }
  if (previous) {
    const queue=entryQueue(pending);
    if (values.siblings) {
      const {cells}=JSON.parse(readFileSync('design/ui-approved.json','utf8'));
      const rows=referenceSiblings(catalog.screens,cells,queue.flatMap(group=>group.targets));
      writeFileSync(values.siblings,JSON.stringify(rows,null,2)+'\n',{flag:'wx'});
      console.error('Required entry reference diagnostics · '+JSON.stringify({
        targets:rows.length,ambiguous:rows.filter(r=>r.status==='ambiguous').length,
        incomplete:rows.filter(r=>r.status==='incomplete').length,noAddress:rows.filter(r=>r.status==='no-address').length,
      }));
    }
    if (values.queue) writeFileSync(values.queue,JSON.stringify(queue,null,2)+'\n',{flag:'wx'});
    console.error('Workflow diagnostics · '+JSON.stringify({...totals,distinctGroups:queue.length,
      groupsWithoutCommonSource:queue.filter(item=>!item.sources.length).length}));
    if (coverage.failed || totals.unreachable || totals.disconnected) process.exitCode=1;
  }
  process.exitCode??=0;
  // Flush large reports even when stdout is a pipe.
  await new Promise<void>(resolve=>process.stdout.write('',()=>resolve()));
  process.exit(process.exitCode);
}
if (!values.inventory) throw Error('Supply --inventory <paired inventory>');
const groups = new Map<string, unknown[]>();
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
type Edge = ReturnType<typeof readiness>['screens'][string]['actions'][number];
const workflow = values.workflow && catalog.workflows[values.workflow];
if (values.workflow && !workflow) throw Error('Unknown workflow');
// Keep a focused control inventory separate from the full action report.
const selected=values.selected?read(join(values.inventory,'selection.json')):undefined;
if(selected && (selected.kind!=='inventory' || !selected.ids?.length ||
  selected.ids.some((id:string)=>!Object.hasOwn(catalog.screens,id)) ||
  new Set(selected.ids).size!==selected.ids.length)) throw Error('Invalid focused inventory');
const arrivals: Record<string, string[]> = {};
for (const [id, s] of Object.entries(catalog.screens)) {
  if(selected && !selected.ids.includes(id))continue;
  if (values.page && values.page !== s.page) continue;
  if (workflow && !workflow.screens.includes(id)) continue;
  if (values.screen && id !== values.screen) continue;
  const row = read(join(values.inventory, 'inventory', id + '.json'));
  const { web, design }: { web: Inventory; design: Inventory } = row.discovery;
  const path = focused.get(id) ?? (values.actions && join(values.actions, 'actions', id + '.json'));
  if (path && !existsSync(path) && values.partial) continue;
  const actions: Edge[] = path ? read(path) : s.actions!.map((action) => ({ action, errors: [] }));
  for (const edge of actions) {
    const { action: a } = edge;
    if (values.destination && a.destination !== values.destination) continue;
    if (path ? accepted(edge) : a.control) continue;
    if (values.reason && diagnosis(edge) !== values.reason) continue;
    if ((values.label && values.label !== a.label) || (values.kind && values.kind !== a.kind)) continue;
    const target = catalog.screens[a.destination]!;
    const audit = edge.result?.destinationAudit;
    if (values.outcomes) {
      const result=edge.result;
      const summary=(side:NonNullable<typeof result>['web'|'design'])=>[side.status,side.path,side.requests,side.heading];
      console.log('Outcome',s.scenario,a.label,JSON.stringify({
        expected:target.scenario,web:result && summary(result.web),design:result && summary(result.design),
        matches:audit?.matches.map(id=>catalog.screens[id]?.scenario),errors:edge.errors,
      }));
    }
    if (audit) {
      if (audit.explanation) console.log(id, a.label, JSON.stringify(
        Array.isArray(audit.explanation) ? audit.explanation[0] : audit.explanation));
      const reason = audit.matches.includes(a.destination)
        ? 'duplicate state'
        : audit.matches.length ? 'different indexed state' : 'no exact indexed state';
      (arrivals[reason] ??= []).push(id+' · '+a.label+' → '+a.destination+' · '+audit.matches.join(', '));
    }
    if (workflow) console.log(id, s.scenario, '·', a.label, '→', a.destination, target.scenario, '·',diagnosis(edge));
    const shared = web.controls.filter((c) =>
      design.controls.some((d) => d.name === c.name && d.role === c.role && d.region === c.region),
    );
    if (values.label) console.log(id, s.url, '→',target.url, '·',
      shared.filter(c=>c.role==='link' && !c.disabled && c.targets.length)
        .map(c=>[c.region,c.name,c.targets.includes(a.destination)?'target':''].filter(Boolean).join('/')).join(' · '));
    if (selected) {
      const options=shared.filter(c=>!c.disabled && !['header','footer','navigation','sidebar'].includes(c.region));
      for (const c of options) if (c.href && design.controls.some(d=>d.href===c.href && d.name===c.name && d.region===c.region && d.role===c.role && !d.disabled))
        console.log("Paired link",s.scenario,c.region,c.name,c.href,c.targets.map(id=>catalog.screens[id]?.scenario).join(","));
      console.log(s.scenario,'·',a.label,'→',target.scenario,'·',options.map(c=>c.name).join(' / '));
    }
    const controls = shared
      .filter(
        (c) =>
          (c.region !== 'footer' && c.region !== 'header') ||
          c.targets.includes(a.destination) ||
          c.name === a.label,
      )
      .map((c) =>
        [
          c.menu,
          c.role,
          c.name,
          c.name === a.label ? c.targets.join(',') : '',
          c.disabled ? 'disabled' : '',
          c.targets.includes(a.destination) ? 'target' : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    if (values.page) console.log(s.scenario, '·', a.label, '→', target.scenario, '·',
      controls.filter(c=>c.startsWith('button ') || c.endsWith(' target')).join(' / '));
    const label =
      a.kind +
      ' ' +
      a.label +
      ' · ' +
      (path ? diagnosis(edge) : 'unbound') +
      (edge.result?.web.heading ? ' · ' + edge.result.web.heading : '');
    const items = groups.get(label) ?? [];
    items.push({
      id,
      scenario: s.scenario,
      from: s.url,
      to: target.url,
      target: target.scenario,
      controls,
      errors: edge.errors,
      result: edge.result,
    });
    groups.set(label, items);
  }
}
const rows = [...groups].sort((a, b) => b[1].length - a[1].length);
writeFileSync(
  join(selected ? values.inventory : values.actions ?? values.inventory, 'groups.json'),
  JSON.stringify(Object.fromEntries(rows), null, 2),
);
if (Object.keys(arrivals).length) {
  writeFileSync(join(selected ? values.inventory : values.actions!, 'arrivals.json'),JSON.stringify(arrivals,null,2));
  for (const [reason,items] of Object.entries(arrivals)) console.log(reason,items.length);
}
for (const [name, items] of rows.slice(0, workflow || selected ? 0 : 30))
  console.log(
    name,
    items.length,
    values.reason === 'browser or fixture failure'
      ? JSON.stringify(items[0]).slice(0, 320)
      : JSON.stringify(items[0]).slice(0, 1500),
  );
