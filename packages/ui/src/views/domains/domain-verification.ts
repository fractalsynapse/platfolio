import { readOperationStatus } from '@platfolio/ui/regions/operation-status.ts';

const interval = 10_000;
const pendingSelector = '[data-domain-pending="true"]';
const resultsSelector = '[data-domain-results]';

export function watchDomains(section: HTMLElement) {
  const form = section.querySelector<HTMLFormElement>('[data-domain-check]');
  const results = section.querySelector<HTMLElement>(resultsSelector);
  const status = section.querySelector<HTMLElement>('[data-domain-status]');
  const recovery = section.querySelector<HTMLAnchorElement>('[data-domain-recovery]');
  const button = form?.querySelector('button');
  const resume = section.dataset.domainResume === 'true';
  if (resume) {
    const url = new URL(location.href);
    url.searchParams.delete('resume');
    history.replaceState(history.state, '', url);
  }
  if (form && results && status && button && recovery) {
    startDomainChecks(section.dataset.domainVerification === 'workspace', form, results, status, button, recovery, resume);
  }
}

function startDomainChecks(workspace: boolean, form: HTMLFormElement, results: HTMLElement, status: HTMLElement,
  button: HTMLButtonElement, recovery: HTMLAnchorElement, resume: boolean) {
  let running = false;
  let stopped = false;
  let timer = 0;
  let request: AbortController | undefined;
  const action = form.querySelector<HTMLInputElement>('[name="action"]');
  let needsRailway = action?.value === 'reconnect';
  const consentMessage = 'Railway authorization is needed. Use Check DNS now to reconnect.';
  const pageUrl = location.pathname + location.search;
  const pending = () => results.querySelector(pendingSelector) !== null;
  const announce = (message: string) => {
    if (status.textContent !== message) status.textContent = message;
  };
  const schedule = (immediate = false) => {
    window.clearTimeout(timer);
    if (!stopped && !running && !document.hidden && (resume || pending())) {
      timer = window.setTimeout(() => void check(false), resume || immediate ? 0 : interval);
    }
  };
  const load = (url: string, options?: RequestInit) => fetch(url, {
    cache: 'no-store', redirect: 'manual', ...options,
    signal: AbortSignal.any([request!.signal, AbortSignal.timeout(25_000)]),
  });

  async function waitForProbe(operationId: string) {
    const target = '/dashboard/operations/' + encodeURIComponent(operationId);
    for (let attempt = 0; attempt < 10; attempt++) {
      const operation = await readOperationStatus(target, AbortSignal.any([request!.signal, AbortSignal.timeout(10_000)]));
      if (!operation) throw new Error('Platfolio couldn’t read the DNS check result.');
      if (operation.ready) return operation.needsRailway === true;
      if (!operation.working) {
        stopped = true;
        recovery.href = target + '?from=verification';
        recovery.hidden = false;
        throw new Error(operation.blocker ?? 'The DNS check needs attention.');
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    throw new Error('The DNS check is still running. Platfolio will check again.');
  }

  async function probe(domainId: string) {
    const body = new FormData(form);
    body.set('action', 'probe');
    body.set('domainId', domainId);
    body.set('key', crypto.randomUUID());
    const response = await load(pageUrl, { method: 'POST', headers: { Accept: 'application/json' }, body });
    if (response.type === 'opaqueredirect') {
      location.assign(pageUrl);
      return false;
    }
    const result = await response.json().catch(() => undefined) as { id?: string; message?: string } | undefined;
    if (response.status === 422) return true;
    if (!response.ok || !result?.id) throw new Error(result?.message ?? 'Platfolio couldn’t check the DNS records.');
    return waitForProbe(result.id);
  }

  async function refresh() {
    const response = await load(pageUrl);
    if (response.type === 'opaqueredirect') {
      location.assign(pageUrl);
      return;
    }
    if (!response.ok) throw new Error('Platfolio couldn’t refresh the domain details.');
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const fresh = page.querySelector(resultsSelector);
    if (!fresh) throw new Error('Platfolio couldn’t refresh the domain details.');
    updateEvidence(results, fresh);
  }

  async function check(manual: boolean) {
    if (running || stopped || document.hidden) return;
    window.clearTimeout(timer);
    running = true;
    button.setAttribute('aria-disabled', 'true');
    if (manual) announce('Checking DNS…');
    request = new AbortController();
    try {
      const checkAll = manual || resume;
      resume = false;
      let reconnect = false;
      if (workspace) {
        const selector = checkAll ? '[data-domain-probe]' : pendingSelector;
        for (const target of results.querySelectorAll<HTMLElement>(selector)) {
          if (document.hidden || request.signal.aborted) break;
          if (target.dataset.domainProbe && await probe(target.dataset.domainProbe)) reconnect = true;
        }
      }
      await refresh();
      needsRailway = reconnect;
      if (manual && needsRailway) form.requestSubmit();
      announce(needsRailway ? consentMessage : pending() ? 'Checking automatically every 10 seconds.' : 'Domain checks updated.');
    } catch (error) {
      if (!request.signal.aborted) announce(error instanceof Error ? error.message : 'Platfolio couldn’t check DNS.');
    } finally {
      running = false;
      button.setAttribute('aria-disabled', String(stopped));
      schedule();
    }
  }

  form.addEventListener('submit', (event) => {
    if (needsRailway && action) {
      action.value = 'reconnect';
      const key = form.querySelector<HTMLInputElement>('[name="key"]');
      if (key) key.value = crypto.randomUUID();
      return;
    }
    event.preventDefault();
    void check(true);
  });
  if (pending() || resume) announce(needsRailway ? consentMessage : 'Checking automatically every 10 seconds.');
  document.addEventListener('visibilitychange', () => schedule(true));
  window.addEventListener('pagehide', () => {
    window.clearTimeout(timer);
    request?.abort();
  });
  window.addEventListener('pageshow', ({ persisted }) => { if (persisted) schedule(); });
  schedule();
}

function updateEvidence(results: HTMLElement, fresh: Element) {
  const focus = document.activeElement;
  const focusedControl = focus instanceof HTMLElement && results.contains(focus) ? focus : undefined;
  const key = focusedControl && evidenceControlKey(focusedControl);
  const replacement = key && Array.from(fresh.querySelectorAll<HTMLElement>('a, button, summary')).find((control) =>
    evidenceControlKey(control) === key);
  for (const detail of results.querySelectorAll<HTMLDetailsElement>('details[open][id]')) {
    fresh.querySelector('#' + CSS.escape(detail.id))?.setAttribute('open', '');
  }
  results.replaceChildren(...fresh.childNodes);
  results.dispatchEvent(new CustomEvent('platfolio:timestamps', {bubbles:true}));
  if (replacement) replacement.focus({ preventScroll: true });
}

function evidenceControlKey(control: HTMLElement) {
  if (control instanceof HTMLButtonElement) {
    return control.dataset.copyText ?? (control.form?.id ? control.form.id + ':' + control.value : undefined);
  }
  if (control instanceof HTMLAnchorElement) return control.getAttribute('href');
  return control.closest('details')?.id;
}
