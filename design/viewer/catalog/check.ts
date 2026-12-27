import { screens as managed } from '../../fixtures/managed/states.ts';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { identityExample, identityStudies } from '../../fixtures/scenarios/identity.ts';
import { templates } from '../../nav/src/server/identity.ts';
import { adapters } from '../../nav/routes.mjs';
import { decisionScenarios } from '../../fixtures/scenarios/decisions.ts';
import { scenarios } from '../../fixtures/scenarios/index.ts';
import { catalog, contract, order, readDesign } from './index.ts';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const web = resolve(root,'apps/web/src/pages');
const ui = resolve(root,'packages/ui/src');
const archive = resolve(root,'design/mockups');
const output = resolve(root,'test-results/design');
const historical = JSON.parse(readDesign('reference/archive.json'));
const identities = parse(readDesign('sitemap.yaml')).identityProvider.views;
const guide = new Set([...readDesign('workflows.md').matchAll(/^#+ (.+)$/gm)].map(([,title])=>
  'workflows.md#'+title!.toLowerCase().replace(/[^\w -]/g,'').replaceAll(' ','-')));
const { screens, workflows, pages, landings, aliases } = catalog;
const has = (map: object,key: string) => assert.ok(Object.hasOwn(map,key),'Unknown reference ' + key);
const asset = (file:string) => assert.ok(resolve(archive,file).startsWith(archive+'/') && existsSync(resolve(archive,file)),file);
assert.equal(catalog.contract,'platfolio.design');
assert.equal(catalog.version,'1.0.0');
// Preserve the investigation of previously indistinguishable screens. A group
// may include both aliases of a state and other states that must be distinct.
const compared=new Set<string>();
const comparisons=['# Screen comparisons','',
  'Each row links to the design viewer. Screens on the same line can share the same rendered state.',
  'Separate lines within a group must remain distinguishable in browser replay.',''];
for (const {reason,states} of catalog.comparisons) {
  assert.ok(reason.trim() && states.length && states.flat().length>=2,reason);
  comparisons.push(reason,'');
  for (const state of states) {
    assert.ok(state.length,reason);
    comparisons.push('- '+state.map(id=>{
      has(screens,id);
      assert.ok(!compared.has(id),'Duplicate comparison '+id);
      compared.add(id);
      return '['+screens[id]!.title+'](http://127.0.0.1:4328/viewer#reviewed/'+id+')';
    }).join(' · '));
  }
  comparisons.push('');
}
assert.equal(compared.size,190,'Keep every previously matching screen in the regression review');
for (const adapter of ['pages/dashboard/mockup-managed-app/[state]','managed/CatalogFixture','managed/ConfigurationFixture','managed/PlatformFixture']) {
  const source=readDesign('nav/src/'+adapter+'.astro');
  assert.match(source,/@platfolio\/ui\/views\/deployment\//,adapter);
  assert.doesNotMatch(source,/<(?:style|section|form|input|button|div|h[1-6])\b/,adapter);
}
assert.deepEqual([...order].sort(),Object.keys(workflows).sort());
for (const {workflow,screen} of Object.values(landings)) assert.ok(workflows[workflow]?.screens.includes(screen),screen);
const byPage: Record<string,string[]> = {};
for (const [id,page] of Object.entries(pages)) {
  assert.ok(['public','workspace','documentation','identity','embedded','handoff'].includes(page.layout),id);
  assert.ok(Object.values(workflows).some(w=>w.pages.includes(id)), 'Missing workflow for page '+id);
  const direct = Object.keys(screens).filter(key=>screens[key]!.page===id);
  if (page.handoff) has(screens,page.handoff);
  byPage[id] = page.handoff ? [...direct,page.handoff] : direct;
  assert.ok(byPage[id].length,'No screen or handoff for '+id);
  if (page.route) {
    assert.equal(id,page.route);
    has(contract.routes,page.route);
  }
  else if (page.identity) has(identities,page.identity);
  else assert.ok(page.surface,id);
}
for (const id of Object.keys(contract.routes)) has(pages,id);
for (const [id,w] of Object.entries(workflows)) {
  assert.ok(w.title && w.acceptance && w.actors.length && w.screens.includes(w.entry),id);
  assert.ok(['hub','spoke','both'].includes(w.installation) && w.objective?.trim() && w.start?.trim() &&
    w.recovery?.length && w.recovery.every(step=>step.trim()),'Incomplete workflow '+id);
  assert.ok(guide.has(w.guide),'Unknown workflow guide '+w.guide);
  assert.equal(new Set(w.screens).size,w.screens.length,'Duplicate screen in '+id);
  for (const page of w.pages) has(pages,page);
  assert.ok(w.operations.length && w.pages.length,id);
  for (const key of w.screens) {
    has(screens,key);
    assert.ok(w.pages.includes(screens[key]!.page),id+' missing page for '+key);
  }
  for (const op of w.operations) assert.ok(contract.operations.has(op),op);
  for (const tool of w.tools) {
    has(contract.tools,tool);
    assert.ok(w.operations.includes(contract.tools[tool]!.operationId),tool+' missing HTTP operation in '+id);
  }
  for (const group of Object.values(w.groups ?? {})) for (const key of Object.keys(group)) assert.ok(w.screens.includes(key),id+' '+key);
  for (const handoff of w.handoffs ?? []) assert.ok(w.screens.includes(handoff),handoff);
  const prior = historical.journeys[w.anchor];
  if (prior) assert.deepEqual(w.screens.filter(s=>prior.includes(s)),prior,id+' historical order');
}
function owners(field:'operations'|'tools',ids:Iterable<string>) {
  return Object.fromEntries(Array.from(ids,id=>{
    const flows=order.filter(key=>workflows[key]![field].includes(id));
    assert.ok(flows.length,'Unindexed '+field+' entry '+id);
    return [id,flows];
  }));
}
const byOperation=owners('operations',contract.operations.keys());
const byTool=owners('tools',Object.keys(contract.tools));
for (const a of Object.keys(historical.journeys)) assert.ok(order.some(k=>workflows[k]!.anchor===a),a);
for (const id of Object.keys(historical.screens)) has(screens,id);
for (const {file,page,screen} of catalog.previews) {
  assert.equal(screens[screen]?.page,page,file);
  asset(file);
  has(pages,page);
}
for (const to of Object.values(aliases)) has(screens,to);
for (const [key,id] of Object.entries(historical.aliases)) assert.equal(aliases[key],id,key);

const anchors = Object.values(workflows).map(w=>w.anchor);
assert.equal(new Set(anchors).size, anchors.length,'Workflow links must be unique');
for (const group of Object.values(catalog.groups)) assert.ok(group.title && group.workflows.length);
const routes = ['index',...adapters].map(page => {
  const file = resolve(web,page+'.astro');
  assert.ok(existsSync(file),file);
  const pattern = ('/'+page).replace(/\/index$/, '') || '/';
  return {file, pattern:new RegExp('^'+pattern.replace(/\[\w+\]/g,'[^/]+').replace('/[...thread]','(?:/feedback/[^/]+)?')+'$')};
});
const imports = new Map<string,string[]>();
function dependencies(file:string, seen = new Set<string>()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  if (!imports.has(file)) {
    const code = readFileSync(file,'utf8');
    const files: string[] = [];
    for (const [,spec] of code.matchAll(/(?:from\s*|(?:@?import)\s*\(?\s*|url\()['"]([^'"]+)['"]/g)) {
      if (!spec?.startsWith('.') && !spec?.startsWith('@platfolio/ui/')) continue;
      const target = resolve(dirname(file),spec.replace('@platfolio/ui/',ui+'/').split('?')[0]!);
      assert.ok(file.startsWith(resolve(root,'design')+'/') || !target.startsWith(resolve(root,'design')+'/') || ['openapi','mcp','sitemap'].some(name=>target===resolve(root,'design',name+'.yaml')),'Production imports '+target);
      if (existsSync(target) && /\.(css|astro|[cm]?[jt]sx?)$/.test(target)) files.push(target);
      else if (target.startsWith(ui+'/')) seen.add(target);
    }
    imports.set(file,files);
  }
  for (const target of imports.get(file)!) dependencies(target,seen);
  return seen;
}
const impact: Record<string,string[]> = {};
const coverage: Record<string,string[]> = {interactive:[],reference:[]};
assert.equal(new Set(historical.reviewed).size,185);
for (const id of historical.reviewed) assert.equal(screens[id]?.review,'reviewed',id);
let variants = 0;
for (const [id,s] of Object.entries(screens)) {
  has(pages,s.page);
  assert.ok(s.state?.trim() && s.evidence?.length && s.evidence.every(line=>line.trim()),'Missing state or acceptance for '+id);
  assert.ok(s.title && ['draft','reviewed','historical'].includes(s.review) && ['interactive','reference'].includes(s.implementation),id);
  assert.ok(s.actions?.length,'Missing workflow transition for '+id);
  coverage[s.implementation]!.push(id);
  for (const action of s.actions ?? []) {
    assert.ok(action.label && (!action.kind || ['open','submit','recovery'].includes(action.kind)),id);
    has(screens,action.destination);
  }
  for (const [variant,reference] of Object.entries(s.references)) {
    assert.match(variant,/^(desktop|compact)-(light|dark)$/);
    if (!reference.startsWith('composed/')) asset(reference);
    else assert.ok(existsSync(resolve(root,'design/reference/composed',id+'-'+variant+'.webp')),'Missing historical capture '+id+' '+variant);
    variants++;
  }
  const original = historical.screens[id];
  if (original) for (const [key,value] of Object.entries(original)) assert.equal(s.references[key],value,id);
  if (s.review==='reviewed') {
    assert.ok(s.visualReview?.finding.trim(),id);
    const basis = s.visualReview!.basis;
    const reference = s.references['desktop-light'];
    if (reference) assert.equal(basis,reference.startsWith('composed/')?'composed':'original',id);
    else assert.ok(['template','prototype','workflow'].includes(basis),id);
  }
  assert.equal(s.implementation,'interactive','Missing HTML preview for '+id);
  assert.ok(s.scenario && s.url?.startsWith('/') && !s.url.startsWith('//'),id);
  has(scenarios,s.scenario);
  if (s.scenario.startsWith('identity-')) {
    const url = new URL(s.url!,'http://localhost');
    const step = url.searchParams.get('step')!;
    const example = identityExample(step,url.pathname);
    assert.ok(example && s.page==='design-library',id);
    const template = templates[url.pathname as keyof typeof templates];
    assert.ok(template && Object.values(identities).some((entry:any)=>entry.template===template+'.ftl'),id);
    const local = s.scenario!=='identity-hub' && ['login','login-update-password'].includes(template);
    const file = template+(local?'-private':'')+(example.github?'-github':'');
    assert.ok(!readDesign('fixtures/identity/'+file+'.html').includes('<script'),id);
    continue;
  }
  if (s.scenario==='identity') {
    const template = templates[s.url! as keyof typeof templates];
    assert.equal(identities[s.page]?.template,template+'.ftl',id);
    assert.ok(!readDesign('fixtures/identity/'+template+'.html').includes('<script'),id);
    continue;
  }
  if (s.scenario==='managed') {
    assert.ok(managed.some(screen=>screen.id===id),id);
    assert.equal(s.url,'/dashboard/mockup-managed-app/'+id);
  }
  const route = s.scenario==='managed' ? {file: resolve(root,'design/nav/src/pages/dashboard/mockup-managed-app/[state].astro')} : routes.find(r=>r.pattern.test(s.url!.split('?')[0]!));
  assert.ok(route,id+' '+s.url);
  if (Object.hasOwn(decisionScenarios,s.scenario)) {
    const seed = decisionScenarios[s.scenario as keyof typeof decisionScenarios];
    assert.equal(s.state,seed.phase,id);
    assert.equal(s.url,(s.page==='operation'?'/dashboard/operations/':'/dashboard/changes/')+seed.id,id);
    assert.ok(s.actions?.length && s.evidence?.length,id);
    for (const dep of dependencies(resolve(root,'design/nav/src/pages/decision.astro'))) {
      if (dep.startsWith(ui+'/')) (impact[relative(root,dep)] ??= []).push(id);
    }
    continue;
  }
  const local = resolve(root,'design/nav/src/pages',relative(web,route.file));
  const url=new URL(s.url!,'http://localhost');
  const query=url.searchParams;
  const adapter=s.scenario.startsWith('enroll-')?'enroll'
    :s.scenario.startsWith('provider-') && query.has('grant')?'grant'
    :s.scenario.startsWith('provider-')?'decision'
    :query.has('invoice') && (s.scenario.startsWith('commerce-development-invoice') || s.scenario==='commerce-development-payment-due')?'billing'
    :query.has('agent')?'agents':query.has('inspect')?'inspection'
    :query.has('choose') && s.scenario.startsWith('store-')?'integration-destination'
    :query.has('step') && url.pathname.endsWith('/connections/server')?'provider':undefined;
  const source = adapter ? resolve(root,'design/nav/src/pages/'+adapter+'.astro') : existsSync(local) ? local : route.file;
  for (const dep of dependencies(source)) if (dep.startsWith(ui+'/')) (impact[relative(root,dep)] ??= []).push(id);
}
for (const [step,entry] of Object.entries(identityStudies)) {
  assert.ok(Object.values(screens).some(s=>s.url===entry.path+'?step='+step),'Missing identity study '+step);
}
const allPages = readdirSync(web,{recursive:true,encoding:'utf8'}).filter(p=>p.endsWith('.astro'));
const views = new Set(Object.values(pages).flatMap(p=>p.views ?? []));
assert.deepEqual([...views].sort(),[...allPages].sort(),'Every web page must be mapped in design/index.yaml');
for (const page of allPages) dependencies(resolve(web,page));
const routesWithoutAdapter = allPages.filter(page=>!routes.some(r=>r.file===resolve(web,page)));
assert.deepEqual(routesWithoutAdapter,[],'Every production Astro page needs a viewer adapter');
const byWorkflow = Object.fromEntries(order.map(id=>{
  const {screens:keys}=workflows[id]!;
  return [id,{interactive:keys.filter(key=>!!screens[key]!.scenario),reference:keys.filter(key=>!screens[key]!.scenario)}];
}));
const members = new Set(order.flatMap(id=>workflows[id]!.screens));
const independent = Object.keys(screens).filter(id=>!members.has(id));
assert.deepEqual(independent,[],'Assign every screen to a workflow');
const reports = Object.fromEntries(Object.entries(impact).map(([component,affected])=>[component,{
  affected, controls:coverage.interactive!.filter(id=>!affected.includes(id)).slice(0,2),
}]));
mkdirSync(output,{recursive:true});
writeFileSync(output+'/comparisons.md',comparisons.join('\n'));
writeFileSync(output+'/impact.json',JSON.stringify(reports,null,2));
writeFileSync(output+'/coverage.json',JSON.stringify({coverage,byPage,byWorkflow,byOperation,byTool,independent,variants,allPages,adapters,routesWithoutAdapter},null,2));
console.log(order.length,'workflows,',Object.keys(screens).length,'screens,',independent.length,'independent,',variants,'variants,',coverage.interactive!.length,'interactive,',allPages.length,'production pages,',Object.keys(byOperation).length,'HTTP operations,',Object.keys(byTool).length,'MCP tools');
