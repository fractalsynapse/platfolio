import { prepareReport } from './reporter.ts';
import { scenarios, type Scenario } from '../scenarios/index.ts';

// Input events for a fresh browser. The caller owns navigation and transport.
// Keep this self-contained because both Astro and Playwright serialize it.
export function initialControls(prefix: string, scenario: Scenario, start: string) {
  const config = scenarios[scenario];
  function initializeControls(
    base: string,
    state: string,
    start: string,
    initial: { query?: string; scope?: string },
  ) {
    if (state.startsWith('priorities-') && location.pathname + location.search === base + start) {
      const observer = new MutationObserver(() => {
        const ballot = document.querySelector<HTMLElement>('[data-priority-workspace]');
        if (!ballot) return;
        observer.disconnect();
        const key = 'platfolio.priority-draft.' + ballot.dataset.scope;
        if (sessionStorage.getItem(key)) return;
        const entries =
          state === 'priorities-remove'
            ? { 'guided-custom-domains': { shortlisted: false } }
            : ['priorities-redistribute', 'priorities-changed'].includes(state)
              ? { 'guided-custom-domains': { credits: 7 }, 'dns-alert': { credits: 2 } }
              : null;
        if (entries)
          sessionStorage.setItem(
            key,
            JSON.stringify({
              revision: state === 'priorities-changed' ? 'previous' : ballot.dataset.revision,
              entries,
            }),
          );
      });
      observer.observe(document.documentElement, { subtree: true, childList: true });
      document.addEventListener('DOMContentLoaded', () => observer.disconnect());
    }
    document.addEventListener('DOMContentLoaded', () => {
      const removal = document.querySelector<HTMLInputElement>(
        '.remove-confirmation input[name=removeTarget]',
      );
      if (
        removal &&
        (state === 'review-remove-studio-sandbox-confirm' ||
          state === 'review-remove-studio-sandbox-project-name-entered')
      ) {
        for (const checkbox of document.querySelectorAll<HTMLInputElement>(
          '.remove-confirmation input[type=checkbox]',
        ))
          checkbox.checked = true;
        if (state.endsWith('entered')) removal.value = 'Studio Sandbox';
      }
      const checklist = document.querySelector<HTMLFormElement>('#handover-verification');
      if (checklist && state.startsWith('job-export-workbench-staging-')) {
        const complete = state.endsWith('checks-complete');
        if (complete || state.endsWith('cutover-checklist') || state.endsWith('destination-checklist')) {
          for (const box of checklist.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) {
            box.checked =
              complete ||
              box.name === 'images' ||
              (box.name === 'data' && state.endsWith('cutover-checklist'));
          }
          if (complete || state.endsWith('cutover-checklist')) {
            for (const selection of checklist.querySelectorAll('select')) selection.value = 'confirmed';
          }
          checklist.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      const smtp = document.querySelector<HTMLInputElement>('[data-smtp-settings] input[name=password]');
      if (smtp) {
        smtp.value = 'example-only';
        smtp.readOnly = true;
      }
      const recovery = document.querySelector<HTMLInputElement>('#recovery-secret');
      const client = document.querySelector<HTMLInputElement>('#recovery-client');
      if (recovery && client) {
        const prepare = () => {
          client.value = 'example-recovery-client';
          recovery.value = 'local-recovery-example-only';
          // Keep server attributes unchanged while the island hydrates.
          for (const field of [client, recovery])
            field.addEventListener('beforeinput', (event) => event.preventDefault());
        };
        const island = recovery.closest('astro-island');
        if (island?.hasAttribute('ssr')) island.addEventListener('astro:hydrate', prepare, { once: true });
        else prepare();
      }
      if (location.pathname + location.search !== base + start) return;
      if (state === 'admin-key-issued') {
        document.querySelector<HTMLButtonElement>('main button[name=action][value=issue]')?.click();
      }
      if (state === 'domains-details' || state === 'domains-workspace-records') {
        document.querySelector('.domain-records-block, .domain-records')?.scrollIntoView({ block: 'start' });
      }
      if (state === 'app-upload-defaults') {
        const field = document.querySelector<HTMLInputElement>('input[type=file][name=hostingDefaults]');
        if (field) {
          const files = new DataTransfer();
          files.items.add(new File(['services: {}\n'], 'hosting.yaml', { type: 'application/yaml' }));
          field.files = files.files;
          field.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      if (state === 'app-reconnected') {
        const pins = document.querySelector<HTMLDetailsElement>('main details:has(summary):not(:has(a))');
        if (pins) pins.open = true;
      }
      // Administration links back to the current address. Following that
      // link must dismiss the account menu just as it does on the gateway.
      if (state === 'admin-menu' && location.pathname + location.search === base + start) {
        const menu = document.querySelector<HTMLDetailsElement>('details.account-menu');
        const opened = 'platfolio.admin-menu.' + base;
        if (menu && !sessionStorage.getItem(opened)) {
          menu.open = true;
          sessionStorage.setItem(opened,'1');
        }
      }
      if (['admin-relay', 'admin-hub-mail', 'admin-relay-status'].includes(state)) {
        document.getElementById('mail')?.scrollIntoView();
        const host = document.querySelector<HTMLInputElement>('#mail input[name=host]');
        if (host && state === 'admin-relay') {
          host.value = 'mail.studio.example';
          host.focus();
        }
      }
      if (state === 'commerce-development-change-capacity') {
        const quantity = document.querySelector<HTMLInputElement>('#next-quantity');
        if (quantity) {
          quantity.value = '100';
          quantity.dispatchEvent(new Event('input', { bubbles: true }));
          quantity.focus();
        }
      }
      if (state === 'commerce-development-contributor') {
        // Let the site's scroll region reach its final height before aligning the section.
        void document.fonts.ready.then(() => {
          requestAnimationFrame(() => {
            document.getElementById('contributor')?.scrollIntoView({ block: 'start', behavior: 'instant' });
          });
        });
      }
      if (state.startsWith('commerce-seller-sales') || state === 'commerce-seller-manage-platform-offers') {
        const heading = state.endsWith('offers')
          ? 'Offers'
          : state.includes('pf-')
            ? 'Prepare a refund'
            : 'Settlements';
        Array.from(document.querySelectorAll('main :is(h2,h3,summary)'))
          .find((el) => el.textContent?.trim() === heading)
          ?.scrollIntoView();
      }
      if (state === 'triage-configure') document.querySelector<HTMLElement>('textarea[name=yaml]')?.focus();
      if (state === 'edition-review-scope')
        document.getElementById('integration-submission')?.scrollIntoView();
      if (state === 'service-draft') {
        const form = document.querySelector<HTMLInputElement>('#service-name')?.form;
        if (form)
          for (const [key, value] of Object.entries({
            capability: 'identity',
            version: '2.1.0',
            audience: 'allowed_teams',
            allowedHubTeamIds: 'product-engineering',
            publicDescription: 'Share verified sign-in with approved applications.',
          })) {
            const input = form.elements.namedItem(key) as HTMLInputElement;
            if (input) {
              input.value = value;
              if (input instanceof HTMLSelectElement) input.dispatchEvent(new Event('change', { bubbles: true }));
            }
          }
      }
      if (state === 'launch-configure') {
        const input = document.querySelector<HTMLInputElement>('main input[name=name]');
        if (input) input.value = 'studio-sandbox';
      }
      if (start.endsWith('?credential=owner'))
        document.querySelector<HTMLButtonElement>('button[value=first-sign-in]')?.click();
      if (state.startsWith('app-') && !document.querySelector('.workspace-error,main [role=alert]')) {
        const mode = state.slice(4);
        const values: Record<string, string> = {};
        if (['tag', 'detected', 'invalid', 'organization', 'taken', 'starter', 'paid'].includes(mode)) {
          Object.assign(values, {
            displayName: 'Studio Notes',
            slug: 'studio-notes',
            repositoryName: mode === 'taken' ? 'studio-web' : 'studio-notes',
            repository: 'fractalsynapse/platfolio-starter-web',
            tag: 'v0.1.0',
            composePath: 'compose.yaml',
          });
          if (mode === 'invalid' || mode === 'detected') {
            values.hostingDefaultsPath = mode === 'invalid' ? 'invalid.yaml' : 'platfolio/hosting.yaml';
            document
              .querySelector('input[name=hostingDefaultsPath]')
              ?.closest('details')
              ?.setAttribute('open', '');
          }
        }
        if (mode === 'edit-label') values.variableValue = 'Studio Field Log';
        if (mode === 'invite') Object.assign(values, { address: 'guest@studio.example', role: 'member' });
        if (mode === 'add-variable')
          Object.assign(values, { variableName: 'LOG_LEVEL', variableValue: 'info' });
        for (const [name, value] of Object.entries(values)) {
          const field = document.querySelector<HTMLInputElement>(
            'main [name="' + name + '"]:not([type=hidden])',
          );
          if (field) {
            field.value = value;
            field.dispatchEvent(new Event('input', { bubbles: true }));
            if (field instanceof HTMLSelectElement && name === 'tag')
              field.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }
      if (
        ['app-invalid', 'app-taken'].includes(state) &&
        !document.querySelector('.workspace-error,main [role=alert]')
      ) {
        document.querySelector<HTMLInputElement>('main input[name=displayName]')?.form?.requestSubmit();
      }
      // Never overwrite the response to a failed submission with the initial draft.
      if (state.startsWith('edition-') && !document.querySelector('main [role=alert]')) {
        const mode = state.slice(8);
        const values: Record<string, string> = {};
        if (mode.startsWith('package-') && mode !== 'package-submit' && mode !== 'package-empty') {
          Object.assign(values, {
            package: mode === 'package-rejected' ? '@platfolio/github' : '@northline/zone-tools',
            version: '1.2.0',
            notes: 'Manage records only for approved zones.',
            source: 'https://example.test/northline/zone-tools',
            proof: 'package_control_challenge',
          });
        }
        if (
          [
            'delivery',
            'upstream',
            'upload',
            'release',
            'source',
            'identity-release',
            'ineligible',
            'unavailable',
          ].includes(mode)
        ) {
          Object.assign(values, {
            version: '0.2.4',
            delivery:
              mode === 'upstream'
                ? 'mixed'
                : mode === 'upload' || mode === 'release'
                  ? 'hub_registry'
                  : 'public_upstream',
            changes: 'Keep the verified application state after reopening the workspace.',
          });
        }
        if (['grant', 'buyer', 'expired'].includes(mode))
          Object.assign(values, {
            buyerTeamId: 'product-engineering',
            localEnd: mode === 'expired' ? '2026-10-01T12:00' : '2027-04-01T12:00',
          });
        if (mode === 'buyer') Object.assign(values, { buyerTeamId: '', localEnd: '' });
        if (mode === 'upload') values.changes = '';
        if (mode === 'package-verify') values.proof = 'provenance';
        if (mode.startsWith('review-') && mode !== 'review-scope')
          values.reason = 'The release matches the declared capabilities and verified digest.';
        for (const [key, value] of Object.entries(values)) {
          const input = document.querySelector<HTMLInputElement>(
            'main [name="' + key + '"]:not([type=hidden])',
          );
          if (input) input.value = value;
        }
        if (
          ['package-rejected', 'ineligible', 'unavailable', 'review-stale'].includes(mode) &&
          !document.querySelector('.workspace-error,main [role=alert]')
        ) {
          const action =
            mode === 'review-stale'
              ? 'button[value=approve_and_publish]'
              : mode === 'package-rejected'
                ? 'input[name=package]'
                : 'select[name=delivery]';
          const control = document.querySelector<HTMLInputElement>(action);
          if (mode === 'review-stale') control?.click();
          else control?.form?.requestSubmit();
        }
      }
      if (state.startsWith('store-')) {
        const mode = state.split('-').slice(3).join('-');
        if (['enable', 'validated', 'imported', 'sdk', 'blocked-package'].includes(mode)) {
          const platform = document.querySelector<HTMLSelectElement>('main select[name=platformId]');
          if (platform) platform.value = 'product-engineering-workbench';
          const pkg = document.querySelector<HTMLInputElement>('main input[name=package]:not([type=hidden])');
          const version = document.querySelector<HTMLInputElement>('main input[name=version]');
          if (
            pkg &&
            version &&
            !document.querySelector('.workspace-error,main [role=alert],main input[name=validationId]')
          ) {
            pkg.value = '@northline/dns';
            version.value = mode === 'sdk' || mode === 'blocked-package' ? '0.8.0' : '1.3.0';
            pkg.form?.requestSubmit();
          }
        }
      }
      if (state.startsWith('priorities-')) {
        const ballot = document.querySelector<HTMLElement>('[data-priority-workspace]');
        const details = ballot?.querySelector('details');
        if (state === 'priorities-edit') {
          const field = document.querySelector<HTMLAnchorElement>('main a[href$="/projects/platfolio/priorities"]');
          if (field) {
            // Focus scrolls the site frame. Wait for its final geometry before
            // scrolling and leave a reviewer who has already moved focus alone.
            window.addEventListener('load', async () => {
              await document.fonts.ready;
              if (document.activeElement === document.body) field.focus();
            }, { once: true });
          }
        }
        if (details && state === 'priorities-collapsed') details.open = false;
      }
      if (state === 'domains-add' || state === 'domains-workspace-add') {
        const field = document.querySelector<HTMLInputElement>('input[name=hostname]');
        if (field && !field.value)
          field.value = state === 'domains-add' ? 'preview.studio.example' : 'studio.example.test';
      }
      const token = document.querySelector<HTMLInputElement>(
        '[aria-label="Railway workspace token"] input[type=password]',
      );
      if (token && !document.querySelector(".workspace-error")) {
        const fill = () => {
          token.value = 'example-only-workspace';
          // React can still be attaching the server-rendered form when Astro
          // dispatches astro:hydrate. Keep its attributes identical during hydration.
          token.addEventListener('beforeinput', (event) => event.preventDefault());
          if (
            ['access-confirm', 'access-mismatch'].includes(state) &&
            token.form &&
            !document.querySelector('.workspace-error')
          ) {
            // Let the hydrated product form seal the synthetic value for this worker.
            const button = token.form.querySelector<HTMLButtonElement>('button[type=submit]')!;
            const observer = new MutationObserver(() => {
              if (!button.disabled) { observer.disconnect(); button.click(); }
            });
            if (!button.disabled) button.click();
            else observer.observe(button, {attributes:true,attributeFilter:['disabled']});
          }
        };
        const island = token.closest('astro-island');
        if (island?.hasAttribute('ssr')) island.addEventListener('astro:hydrate', fill, { once: true });
        else fill();
      }
      if (state === 'access-replacement' && !document.querySelector('#oci-key-token,.workspace-error')) {
        document.querySelector<HTMLButtonElement>('button[value=rotate]')?.click();
      }
      if (state.startsWith('triage-')) {
        const mode = state.slice(7);
        if (mode === 'compare') {
          const decision = document.querySelector<HTMLSelectElement>('select[name=disposition]');
          const proposal = document.querySelector<HTMLInputElement>('input[name=canonicalProposalId]');
          if (decision && proposal) {
            decision.value = 'merge';
            proposal.value = 'guided-custom-domains';
            proposal.focus();
          }
        }
        if (
          [
            'expired',
            'enable',
            'issue',
            'pull',
            'running',
            'actions',
            'templates',
            'run',
            'denied',
            'tool',
            'allowed',
            'worker-review',
            'worker-ok',
            'general',
            'acknowledged',
          ].includes(mode) && !(mode === 'expired' && document.querySelector('main a[href="/support-authorization"],main button[value=disconnect]'))
        ) {
          // The compact section menu is also a disclosure. Open the task inside the content panel.
          const section = document.querySelector<HTMLDetailsElement>(
            'main section.workspace-block > details',
          );
          if (section) {
            section.open = true;
            section.scrollIntoView({ block: 'center' });
          }
        }
        if (mode === 'authorize' && !document.querySelector('.workspace-error'))
          document.querySelector<HTMLButtonElement>('button[value=authorize]')?.click();
        const draft: Record<string, string> = {};
        if (mode === 'boosted')
          Object.assign(draft, {
            kind: 'substantive',
            message: 'We reproduced the missing status and are checking the refresh.',
          });
        if (['decision', 'risks'].includes(mode) && !document.querySelector('main input[name=pullRequest]'))
          Object.assign(draft, {
            decision: 'accepted',
            rationale: 'The verified status must survive navigation.',
            feasibility: 'Keep the latest observation during refresh.',
            cost: 'One interface change and a regression check.',
            risk: 'Do not hide stale evidence.',
          });
        if (mode === 'link') draft.pullRequest = 'https://example.test/review/14';
        if (mode === 'return') draft.reason = 'Status resets when reopening Domains.';
        if (mode === 'candidate') Object.assign(draft, { listingId: 'field-notes', releaseId: '0.2.1' });
        for (const [key, value] of Object.entries(draft)) {
          const field = document.querySelector<HTMLInputElement>('main [name="' + key + '"]');
          if (field) field.value = value;
        }
      }
      if (state === 'relay-unavailable' && start.endsWith('/password?request=1')) {
        history.replaceState(null, '', location.pathname);
        document.querySelector<HTMLFormElement>('.account-recovery + form')?.requestSubmit();
      }
      if (state === 'runner-inventory' && start.endsWith('?reject=1'))
        document.querySelector<HTMLInputElement>('[name=reason]')?.focus();
      if (state === 'support-owner' && start.endsWith('?edit=1'))
        document.querySelector<HTMLInputElement>('main [name=title]')?.focus();
      if (state.startsWith('feedback'))
        document.querySelector<HTMLButtonElement>('[data-feedback-toggle]')?.click();
      if (initial.query !== undefined) {
        const trigger = document.querySelector<HTMLButtonElement>('.search-trigger');
        const island = trigger?.closest('astro-island');
        const show = () => {
          trigger?.click();
          const field = document.querySelector<HTMLInputElement>('.workspace-search input');
          const select = document.querySelector<HTMLSelectElement>('.workspace-search select');
          if (select && initial.scope) {
            select.value = initial.scope;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (field && initial.query) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
              field,
              initial.query,
            );
            field.dispatchEvent(new Event('input', { bubbles: true }));
          }
        };
        if (island?.hasAttribute('ssr')) island.addEventListener('astro:hydrate', show, { once: true });
        else show();
      }
      if (state === 'switcher' && location.pathname.endsWith('/dashboard')) {
        document.querySelector('details.link-disclosure')?.setAttribute('open', '');
      }
      if (state === 'review-role') {
        const field = document.querySelector<HTMLSelectElement>('select[name=role]');
        if (field) field.value = 'owner';
      }
    });
  }
  const report = scenario.startsWith('report-') ? scenario.slice(7) : '';
  const seed =
    report && start.endsWith('/domains')
      ? 'document.documentElement.dataset.report=' +
        JSON.stringify(report) +
        ';document.addEventListener("DOMContentLoaded",()=>{if(location.pathname===' +
        JSON.stringify(prefix + start) +
        ')(' +
        prepareReport.toString() +
        ')(' +
        JSON.stringify(report) +
        ')});'
      : '';
  return (
    '/* initial-controls */' +
    seed +
    '(' +
    initializeControls.toString() +
    ')(' +
    [prefix, scenario, start, config].map((value) => JSON.stringify(value)).join(',') +
    ');'
  );
}
