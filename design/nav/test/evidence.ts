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
    document.addEventListener('DOMContentLoaded',()=>{
      const visits=JSON.parse(sessionStorage.getItem(key)??'[]');
      visits.push({start,method,path:location.pathname.slice(base.length)+location.search});
      sessionStorage.setItem(key,JSON.stringify(visits));
    },{once:true});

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
  return {entries,interactions:interactions.length,
    uniqueDestinations:[...new Set(interactions.flatMap(e=>e.matchingScreens.length===1?e.matchingScreens:[]))],
    ambiguousVisits:interactions.filter(e=>e.matchingScreens.length>1).length};
}
