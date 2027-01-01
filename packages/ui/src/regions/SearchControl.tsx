import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { components } from '@platfolio/api-contract/product-types';
import '@platfolio/ui/regions/search.css';
import { showSiteDialog } from '@platfolio/ui/components/site-dialog.ts';

type Hit = components['schemas']['SearchHit'];
type SearchPage = components['schemas']['SearchHitPage'];
type Scope = Hit['scope'];
type Team = { id: string; slug: string; displayName: string };
type Request = { query: string; scope: Scope };
type Results = { key: string; hits: Hit[]; cursor?: string; unavailable?: boolean };
const labels: Record<Hit['kind'], [string, string, string]> = {
  app: ['Apps', 'App', '▣'],
  team: ['Teams', 'Team', '♧'],
  deployment: ['Deployments', 'Deployment', '↪'],
  platform: ['Marketplace platforms', 'Platform', '◈'],
  shared_service: ['Shared services', 'Shared service', '◇'],
  docs: ['Documentation', 'Help article', '▤'],
  integration: ['Integrations', 'Integration', '⊕'],
};

function searchRequest(query: string, scope: Scope, team?: Team) {
  const params = new URLSearchParams({ q: query.trim(), scope });
  if (scope === 'team' && team) params.set('teamId', team.id);
  return params;
}

async function search(params: URLSearchParams, signal: AbortSignal): Promise<SearchPage> {
  const response = await fetch('/dashboard/search.json?' + params, { signal, redirect: 'error' });
  if (!response.ok) throw new Error('Search is unavailable');
  const page: SearchPage = await response.json();
  // Only the marketplace scope can link to the enrolled hub.
  return { ...page, items: page.items.filter(({ link, scope }) => {
    const target = new URL(link.href);
    return target.origin === location.origin ||
      scope === 'marketplace' && params.get('scope') === 'marketplace' && ['http:', 'https:'].includes(target.protocol);
  }) };
}

export default function SearchControl({ team, teams, installation }: { team?: Team; teams: Team[]; installation: string }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const activeRequest = useRef<AbortController>(null);
  const restoring = useRef(false);
  const [open, setOpen] = useState(false);
  const [{ query, scope }, setRequest] = useState<Request>({ query: '', scope: team ? 'team' : 'installation' });
  const [found, setFound] = useState<Results>();
  const [retry, setRetry] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const key = searchRequest(query, scope, team).toString();
  const current = found?.key === key ? found : undefined;

  function show() {
    if (!dialog.current || dialog.current.open) return;
    showSiteDialog(dialog.current);
    setOpen(true);
    input.current?.focus();
  }

  useEffect(() => {
    function shortcuts(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey ||
        event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="textbox"], dialog')) return;
      event.preventDefault();
      show();
    }
    function resume() {
      const saved = history.state?.platfolioSearch as Request | undefined;
      if (restoring.current || !saved || typeof saved.query !== 'string' || saved.query.length > 200 ||
        saved.scope !== 'installation' && saved.scope !== 'marketplace' && !(saved.scope === 'team' && team)) return;
      restoring.current = true;
      setFound(undefined);
      setRequest(saved);
      setRetry((version) => version + 1);
      show();
    }
    if (performance.getEntriesByType('navigation').some((entry) => (entry as PerformanceNavigationTiming).type === 'back_forward')) resume();
    function handleShow(event: PageTransitionEvent) { if (event.persisted) resume(); }
    document.addEventListener('keydown', shortcuts);
    window.addEventListener('pageshow', handleShow);
    return () => {
      document.removeEventListener('keydown', shortcuts);
      window.removeEventListener('pageshow', handleShow);
    };
  }, [team]);

  useEffect(() => {
    if (!open || !query.trim()) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    const timer = window.setTimeout(async () => {
      try {
        const page = await search(new URLSearchParams(key), controller.signal);
        if (!controller.signal.aborted) setFound({ key, hits: page.items, ...(page.nextCursor ? { cursor: page.nextCursor } : {}) });
      } catch {
        if (!controller.signal.aborted) setFound({ key, hits: [], unavailable: true });
      }
    }, 180);
    return () => { clearTimeout(timer); activeRequest.current?.abort(); };
  }, [key, open, query, retry]);

  async function showMore() {
    if (!current?.cursor || loadingMore) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    const params = new URLSearchParams(key);
    params.set('cursor', current.cursor);
    setLoadingMore(true);
    try {
      const page = await search(params, controller.signal);
      if (!controller.signal.aborted) setFound({ key, hits: [...current.hits, ...page.items],
        ...(page.nextCursor ? { cursor: page.nextCursor } : {}) });
    } catch {
      if (!controller.signal.aborted) setFound({ key, hits: [], unavailable: true });
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  function change(next: Request) {
    activeRequest.current?.abort();
    setLoadingMore(false);
    setFound(undefined);
    setRequest(next);
  }

  function close() {
    setOpen(false);
    change({ query: '', scope: team ? 'team' : 'installation' });
    restoring.current = false;
    const state = { ...history.state };
    delete state.platfolioSearch;
    history.replaceState(state, '');
    trigger.current?.focus();
  }

  const shortcuts = (event: KeyboardEvent<HTMLDialogElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target !== input.current && !target.matches('a[data-search-result]')) return;
    const anchors = Array.from(results.current?.querySelectorAll<HTMLAnchorElement>('a[data-search-result]') ?? []);
    if (!anchors.length) return;
    const index = target instanceof HTMLAnchorElement ? anchors.indexOf(target) : -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? Math.min(index + 1, anchors.length - 1) : index < 0 ? anchors.length - 1 : index - 1;
      (anchors[next] ?? input.current)?.focus();
    } else if (event.key === 'Enter' && target === input.current) {
      event.preventDefault();
      anchors[0]?.click();
    }
  };

  function remember(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    restoring.current = false;
    history.replaceState({ ...history.state, platfolioSearch: { query, scope } }, '');
  }

  const grouped = new Map<Hit['kind'], Hit[]>();
  for (const hit of current?.hits ?? []) {
    const group = grouped.get(hit.kind);
    if (group) group.push(hit);
    else grouped.set(hit.kind, [hit]);
  }
  const suggestion = team
    ? { href: '/dashboard/teams/' + encodeURIComponent(team.slug), title: team.displayName, context: 'Team · ' + installation }
    : { href: '/dashboard', title: 'Your workspaces', context: installation };
  return <>
    <button type="button" ref={trigger} data-review-id="search.open" data-review-component="SearchControl" className="search-trigger" aria-label="Search or go to" aria-haspopup="dialog" onClick={show}>
      <span className="search-icon" aria-hidden="true" /><span className="search-trigger-label">Search or go to</span><kbd aria-hidden="true">/</kbd>
    </button>
    <dialog ref={dialog} className="workspace-search" aria-labelledby={id} onClose={close} onKeyDown={shortcuts}>
      <div className="search-fields">
        <div className="search-title"><h2 id={id}>Search or go to</h2>
          <button type="button" className="search-icon-button" aria-label="Close search" onClick={() => dialog.current?.close()}>×</button></div>
        <div className="search-input"><span className="search-icon" aria-hidden="true" />
          <input ref={input} data-review-id="search.query" data-review-component="SearchControl" type="text" inputMode="search" maxLength={200} autoComplete="off" aria-label="Search apps, deployments, and more"
            placeholder="Search apps, deployments, and more" value={query} onChange={(event) => change({ scope, query: event.target.value })} />
          {query && <button type="button" className="search-icon-button" aria-label="Clear search"
            onClick={() => { change({ scope, query: '' }); input.current?.focus(); }}>×</button>}
        </div>
        <label className="search-scope"><span>Search in</span>
          <select aria-label="Search in" value={scope} onChange={(event) => change({ query, scope: event.target.value as Scope })}>
            {team && <option value="team">{team.displayName}</option>}
            <option value="installation">All teams in {installation}</option>
            <option value="marketplace">Hub marketplace</option>
          </select>
        </label>
      </div>
      <div ref={results} className="search-results">
        {!query.trim() ? <section aria-label="Go to"><h3>Go to</h3>
          <SearchResult title={suggestion.title} href={suggestion.href} context={suggestion.context} icon={labels.team[2]} onClick={remember} />
        </section> : !current ? <p className="search-message" role="status">Searching…</p>
          : current.unavailable ? <div className="search-message" role="status"><strong>Search is unavailable</strong>
            <p>Try searching again in the same scope.</p>
            <button type="button" className="button secondary" onClick={() => { setFound(undefined); setRetry(retry + 1); }}>Retry search</button></div>
          : <>
            {current.hits.length === 0 && !current.cursor && <div className="search-message" role="status"><strong>No results in this scope</strong>
              <p>Try another search or choose a different scope.</p></div>}
            {Array.from(grouped, ([kind, hits]) => <section key={kind} aria-label={labels[kind][0]}>
              <h3>{labels[kind][0]}</h3>
              {hits.map((hit) => {
                const owner = teams.find(({ id: teamId }) => teamId === hit.teamId);
                const context = owner?.displayName ?? (scope === 'marketplace' ? 'Hub marketplace' : installation);
                return <SearchResult key={hit.id} title={hit.title} href={hit.link.href} context={labels[kind][1] + ' · ' + context}
                  external={scope === 'marketplace' && new URL(hit.link.href).origin !== location.origin}
                  icon={labels[kind][2]} onClick={remember} />;
              })}
            </section>)}
            {current.cursor && <button type="button" className="button secondary search-more" disabled={loadingMore}
              onClick={() => void showMore()}>{loadingMore ? 'Searching…' : 'More results'}</button>}
          </>}
      </div>
      <div className="search-footer"><span className="search-shortcuts" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> Move
        <kbd>Enter</kbd> Open <kbd>Esc</kbd> Close</span><span>{scope === 'marketplace' ? 'Platfolio Hub marketplace' : installation}</span></div>
    </dialog>
  </>;
}

function SearchResult({ title, href, context, icon, external, onClick }: {
  title: string; href: string; context: string; icon: string; external?: boolean;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return <a className="search-result" href={href} onClick={onClick} data-search-result>
    <span className="search-result-icon" aria-hidden="true">{icon}</span><span><strong>{title}</strong><small>{context}</small></span>
    <span className="search-result-arrow" aria-hidden="true">{external ? '↗' : '›'}</span>
  </a>;
}
