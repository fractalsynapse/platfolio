import type {Page} from '@playwright/test';
import {catalog} from '../../viewer/catalog/index.ts';

interface Visit {
  start: string;
  method: 'link'|'submit'|'reload'|'direct'|'unattributed';
  path: string;
}

// Observe the real document in the test browser. No hooks or recorded input values
// in either application. A new selection or refresh cannot claim an earlier click.
export async function observeJourneys(page:Page) {
  await page.addInitScript(()=>{
    if (window===parent || parent!==top || !location.pathname.startsWith('/preview/')) return;
    const key='review.playwright.visits';
    const pending='review.playwright.navigation';
    const base=location.pathname.split('/').slice(0,4).join('/');
    const start=base.split('/')[3];
    const source=location.origin+location.pathname+location.search;
    const action=JSON.parse(sessionStorage.getItem(pending)??'null');
    sessionStorage.removeItem(pending);
    const nav=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
    const method=nav?.type==='reload'?'reload':
      action?.base===base && action.source===document.referrer && nav?.type==='navigate'?action.method:
      document.referrer.startsWith(location.origin+'/viewer')?'direct':'unattributed';
    // Record the committed document here. A reviewer can follow a visible link
    // before deferred development scripts finish and DOMContentLoaded fires.
    const visits=JSON.parse(sessionStorage.getItem(key)??'[]');
    visits.push({start,method,path:location.pathname.slice(base.length)+location.search});
    sessionStorage.setItem(key,JSON.stringify(visits));

    let form:HTMLFormElement|null=null;
    document.addEventListener('click',event=>{
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      sessionStorage.removeItem(pending);
      form=event.target.closest('form');
      const anchor=event.target.closest('a[href]');
      if (anchor instanceof HTMLAnchorElement && !anchor.download && !anchor.target &&
          !anchor.getAttribute('href')?.startsWith('#')) {
        sessionStorage.setItem(pending,JSON.stringify({base,source,method:'link'}));
      }
    },true);
    document.addEventListener('keydown',event=>{
      if (event.isTrusted && event.key==='Enter' && event.target instanceof Element) form=event.target.closest('form');
    },true);
    document.addEventListener('submit',event=>{
      if (form && event.target===form) sessionStorage.setItem(pending,JSON.stringify({base,source,method:'submit'}));
      form=null;
    },true);
  });
}

export async function journeyEvidence(page:Page) {
  const visits:Visit[]=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('review.playwright.visits')??'[]'));
  // The session's starting fixture is unambiguous. A destination can be shared
  // by multiple states. Matching an address does not prove any of those states.
  const screens=Object.entries(catalog.screens);
  const entries=visits.map(visit=>{
    const matchingScreens=screens.filter(([,screen])=>screen.url===visit.path).map(([id])=>id);
    return {...visit,matchingScreens};
  });
  const interactions=entries.filter(entry=>entry.method==='link'||entry.method==='submit');
  // A shared URL cannot prove a particular destination. Require a real control
  // in a session started in the workflow and a different, uniquely addressed
  // screen in the same workflow. Preserve the visit for inspection.
  const journeys=Object.fromEntries(Object.entries(catalog.workflows).map(([id,workflow])=>{
    const members=new Set(workflow.screens);
    const reached=interactions.find(entry=>members.has(entry.start) && entry.matchingScreens.length===1 &&
      entry.matchingScreens[0]!==entry.start && members.has(entry.matchingScreens[0]!));
    return [id,reached ? {start:reached.start,method:reached.method,destination:reached.matchingScreens[0]!} : null] as const;
  }));
  return {entries,journeys,interactions:interactions.length,
    uniqueDestinations:[...new Set(interactions.flatMap(e=>e.matchingScreens.length===1?e.matchingScreens:[]))],
    ambiguousVisits:interactions.filter(e=>e.matchingScreens.length>1).length};
}

// A bookmarked entry and an action reaching the same URL prove different things.
// Report both, and keep ambiguous destinations out of the arrival count.
export function workflowEvidence(visits:Awaited<ReturnType<typeof journeyEvidence>>,runs:object[]) {
  const rows=['# Browser evidence by workflow','',
    'Every direct visit checks the loaded screen in both themes at 1440, 768 and 360 CSS pixels.',
    'Starts count screens whose session included a link or submission. Arrivals count unique destinations reached by those controls.',
    'Screens can belong to multiple workflows. Shared addresses, reloads and direct opens are excluded from arrivals.',
    'The example links show a starting session and one distinct screen reached within that workflow. Intermediate steps may occur.',
    'These counts describe local fixture replay. They cannot establish visual approval or live service behavior.','',
    '| Workflow | Six direct checks | Starts | Arrivals | Example |',
    '| --- | ---: | ---: | ---: | --- |'];
  const opened=new Map<string,Set<string>>();
  for (const run of runs) {
    if (!('direct' in run && typeof run.direct==='string' && 'width' in run && 'theme' in run)) continue;
    const variants=opened.get(run.direct) ?? new Set<string>();
    variants.add(run.width+'-'+run.theme);
    opened.set(run.direct,variants);
  }
  const starts=new Set(visits.entries.filter(r=>r.method==='link'||r.method==='submit').map(r=>r.start));
  const arrivals=new Set(visits.uniqueDestinations);
  for (const id of Object.values(catalog.groups).flatMap(group=>group.workflows)) {
    const w=catalog.workflows[id]!;
    const count=(ids:Set<string>)=>w.screens.filter(key=>ids.has(key)).length;
    const matrix=w.screens.filter(key=>opened.get(key)?.size===6).length;
    const example=visits.journeys[id];
    const link=(key:string)=>'['+catalog.screens[key]!.title.replaceAll('|','&#124;')+'](http://127.0.0.1:4328/viewer#reviewed-workflow/'+w.anchor+'/'+key+')';
    const pair=example ? link(example.start)+' → '+link(example.destination) : 'Missing interaction';
    rows.push('| ['+id+' '+w.title+'](http://127.0.0.1:4328/viewer#reviewed-workflow/'+w.anchor+') | '+
      matrix+' / '+w.screens.length+' | '+count(starts)+' | '+count(arrivals)+' | '+pair+' |');
  }
  return rows.join('\n')+'\n';
}
