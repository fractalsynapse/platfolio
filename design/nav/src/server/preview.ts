import { initialControls } from '../../../fixtures/runtime/controls.ts';
import type { Scenario } from '../../../fixtures/scenarios/index.ts';

// Adapt destinations in the design document only. The real gateway always owns its own origin.
export function bridge(prefix: string, scenario: Scenario, start: string, replacementCancelled=false, initialize=true) {
  function install(base: string, state: string) {
    // The HTML can become visible before deferred modules finish loading.
    // Notify the viewer as soon as the new document takes over the frame.
    if (window.parent !== window && window.frameElement?.id==='product') {
      // Commit the current history entry synchronously, before the body is
      // parsed. A reviewer can reload before DOMContentLoaded or postMessage.
      window.parent.dispatchEvent(new CustomEvent('preview-location',{detail:document}));
    }
    const local = (value: string) => {
      const url = new URL(value, location.href);
      if (url.origin === 'https://invoice.stripe.com' && state.startsWith('priorities-credit-subscription')) {
        const project = /^\/i\/fixture-project-credits-(platfolio|shared-identity)$/.exec(url.pathname)?.[1];
        if (project) return base + '/payments/project-credits/' + project;
      }
      if (url.origin !== location.origin) return base + '/handoff';
      if (url.pathname.startsWith('/preview/')) return url.href;
      // Simulate the sign-in continuation only when following the storefront CTA.
      if (
        state.startsWith('store-') &&
        location.pathname.startsWith(base + '/integrations/') &&
        url.pathname === '/sign-in' &&
        url.searchParams.get('next') === '/dashboard'
      )
        return location.pathname + '?choose=1';
      return base + url.pathname + url.search + url.hash;
    };
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (
        input instanceof URL &&
        input.origin === location.origin &&
        input.pathname.startsWith('/dashboard/')
      )
        input = local(input.href);
      if (
        typeof input === 'string' &&
        /^\/(dashboard\/search|dashboard\/operations\/|feedback-handoff|embed\/support)/.test(input)
      )
        input = local(input);
      return fetch(input, init);
    };
    document.addEventListener(
      'click',
      (e) => {
        const link = e.target instanceof Element && e.target.closest('a');
        if (
          link &&
          (!link.download || link.pathname === '/dashboard/setup') &&
          link.getAttribute('href') &&
          !link.getAttribute('href')!.startsWith('#')
        ) {
          link.href = local(link.href);
          // Keep the account window mounted while the local provider asks for consent.
          const separate=link.pathname===base+'/support-authorization' ||
            link.pathname.startsWith(base+'/priority-credits/feedback/');
          if (!separate || link.target!=='_blank') link.target = '_self';
        }
      },
      true,
    );
    // Some islands cancel the first submit and later call native submit()
    // without dispatching another event. Route explicit destinations early.
    // Forms without an action already default to the current preview URL.
    document.addEventListener('submit', (e) => {
      if (!(e.target instanceof HTMLFormElement)) return;
      const action = e.target.getAttribute('action');
      if (action) e.target.setAttribute('action', local(action));
      if (e.target.hasAttribute('target')) e.target.target = '_self';
    }, true);
    document.addEventListener('DOMContentLoaded', () => {
      if (window.parent !== window) window.parent.postMessage('preview-ready', location.origin);
    });
  }
  return (
    '<script>(' +
    install.toString() +
    ')(' +
    JSON.stringify(prefix) +
    ',' +
    JSON.stringify(scenario) +
    ')</script>' +
    '<script>' +
    // Reproduce the rejection on reload. Cancel and reopen must leave a
    // fresh replacement draft without submitting the rejected token again.
    (initialize ? initialControls(prefix, scenario==='access-mismatch' && replacementCancelled?'access-replace':scenario, start) : "") +
    '</script>'
  );
}
