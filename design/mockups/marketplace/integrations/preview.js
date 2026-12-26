const root = document.querySelector('#app');
const railwayTokenReviewPrefix = 'review-railway-token/';
const railwayTokenReview = location.hash.startsWith('#' + railwayTokenReviewPrefix);
const storageKey = railwayTokenReview ? 'platfolio-railway-token-review-v1' : 'platfolio-integration-marketplace-preview-v1';
const defaultState = {
  activations: railwayTokenReview ? { spoke: { railway: { 'Entire workspace': { enabled: true } } } } : {},
  connections: {}, targets: {}, imports: {}, customReleases: {},
  submissions: {}, draft: null, hidden: {}, withdrawn: {}, runners: {}, theme: 'system',
};
const filters = { query: '', category: '', publisher: '' };
let state = readState();
let route;

function readState() {
  try {
    return { ...defaultState, ...JSON.parse(sessionStorage.getItem(storageKey) ?? '{}') };
  } catch {
    return { ...defaultState };
  }
}

function save() {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Browsers with restricted file storage can still use the preview in one open page.
  }
}

Object.assign(releases, state.customReleases);

function parseRoute() {
  const start = railwayTokenReview ? railwayTokenReviewPrefix.length + 1 : 1;
  const [hash, query] = (location.hash.slice(start) || 'hub/catalog').split('?');
  const [context, view = 'catalog', id = ''] = hash.split('/');
  const params = new URLSearchParams(query);
  return {
    context: Object.hasOwn(contexts, context) ? context : 'hub',
    view, id: decodeURIComponent(id), event: params.get('event'),
  };
}

function go(view, id = '', context = route.context, event = '') {
  save();
  const next = path(view, id, context) + (event ? '?event=' + encodeURIComponent(event) : '');
  if (location.hash === next) render(true);
  else location.hash = next;
}

function defaultTarget() {
  return route.context === 'spoke' ? 'Starter Web' : contexts[route.context].team;
}

function currentTarget() {
  return state.targets[route.context] ?? defaultTarget();
}

function getActivation(id, target = currentTarget()) {
  const activations = state.activations[route.context] ?? {};
  const scopes = activations[id];
  const exact = scopes?.[target];
  const workspace = scopes?.['Entire workspace'];
  if (exact?.superseded) return;
  if (exact || route.context !== 'spoke' || !workspace?.enabled) return exact;
  const hasOverride = Object.entries(activations).some(([otherId, otherScopes]) =>
    otherId !== id && releases[otherId]?.name === releases[id]?.name && otherScopes[target] && !otherScopes[target].superseded);
  return hasOverride ? undefined : workspace;
}

function getConnection(id) {
  const connections = state.connections[route.context];
  return connections?.[releases[id]?.name]?.[currentTarget()] ?? connections?.[id]?.[currentTarget()];
}

function setActivation(id, target, enabled) {
  const previous = recordedPin(releases[id]);
  state.activations[route.context] ??= {};
  if (enabled) {
    for (const [previousId, scopes] of Object.entries(state.activations[route.context])) {
      if (previousId !== id && releases[previousId]?.name === releases[id]?.name && scopes[target]) {
        scopes[target].superseded = true;
      }
    }
  }
  state.activations[route.context][id] ??= {};
  state.activations[route.context][id][target] = { target, enabled, previousId: previous?.id !== id ? previous?.id : previous?.activation.previousId };
  state.targets[route.context] = target;
}

function setConnection(id, connection) {
  const name = releases[id].name;
  state.connections[route.context] ??= {};
  state.connections[route.context][name] ??= {};
  if (connection) state.connections[route.context][name][currentTarget()] = connection;
  else {
    delete state.connections[route.context][name][currentTarget()];
    if (state.connections[route.context][id]) delete state.connections[route.context][id][currentTarget()];
  }
}

function canEnable(release) {
  if (state.withdrawn[Object.keys(releases).find(id => releases[id] === release)]) return false;
  if (route.context === 'spoke') return true;
  const hub = contexts[route.context].kind === 'hub';
  return hub && release.official && release.hub === true;
}

function catalogVisible(id, release) {
  return !state.hidden[id] && !state.withdrawn[id] && !release.local;
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : state.theme;
  const selector = document.querySelector('#appearance');
  if (selector) selector.value = state.theme;
}

function render(focus = false) {
  const previousContext = route?.context;
  const previousRole = route && catalogRole();
  route = parseRoute();
  if (previousContext && (previousContext !== route.context || previousRole !== catalogRole())) Object.assign(filters, { query: '', category: '', publisher: '' });
  const signingIn = route.view === 'github-login' && ['hub', 'spoke'].includes(contexts[route.context].kind);
  const reviewer = route.context === 'reviewer';
  const id = Object.hasOwn(releases, route.id) ? route.id : 'cloudflare';
  const release = releases[id];
  let view;
  if (reviewer) {
    view = route.view === 'review' ? review(state.submissions[route.id]) : queue();
  } else {
    const views = {
      catalog, platforms, installed,
      manage: () => manageRelease(release),
      switch: () => switchRelease(release, id),
      disconnect: () => disconnectRelease(release, id),
      journeys: journeyDirectory,
      journey: integrationJourney,
      'workspace-domains': workspaceDomainJourney,
      'dns-provider': () => route.context === 'spoke' ? dnsProviderJourney() : workspaceDomainJourney(),
      'github-sso': githubSso,
      'railway-token': () => route.context === 'spoke' ? railwayTokenJourney() : connections(),
      'server-keys': () => route.context === 'spoke' ? serverKeys() : connections(),
      'server-runners': () => contexts[route.context].kind === 'hub' ? serverRunners() : connections(),
      'github-login': githubLogin,
      detail: () => detail(release, id),
      choose: () => chooseScope(release, id),
      enable: () => enable(release, id),
      disable: () => disable(release, id),
      import: () => route.context === 'spoke' ? importPreview() : catalog(),
      domains: () => domains(release, id),
      'domain-review': () => domainReview(release, id),
      'domain-verified': () => domains(release, id),
      connections,
      connect: () => connect(release, id),
      connected: () => connected(release, id),
      publishing, submit,
      submitted: () => submitted(state.submissions[route.id]),
    };
    const publicView = route.context === 'public';
    const viewAllowed = !publicView || ['catalog', 'platforms', 'detail', 'choose'].includes(route.view);
    view = viewAllowed && Object.hasOwn(views, route.view) ? views[route.view]() : catalog();
  }
  root.innerHTML = signingIn ? view : contextShell(view);
  applyTheme();
  if (focus) {
    window.scrollTo(0, 0);
    document.querySelector('#main').focus({ preventScroll: true });
  }
}

function handleTheme(theme) {
  state.theme = theme === 'next' ? (document.documentElement.dataset.theme === 'light' ? 'dark' : 'light') : theme;
  save();
  applyTheme();
}

function updateCatalog() {
  document.querySelector('#results').innerHTML = catalogResults();
}

function parsedPackage(form) {
  const name = String(form.get('package')).trim();
  const version = String(form.get('version')).trim();
  const validName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name);
  const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version);
  let error;
  if (!validName || !exactVersion) {
    error = { title: 'Enter an npm package name and exact version', body: 'For example, enter @northline/dns and 0.9.2.' };
  } else if (name === '@northline/dns' && version === '0.8.0') {
    error = { title: 'This release requires an unsupported SDK', body: 'Version 0.8.0 declares SDK ^0.8. This workspace supports SDK 1.x. Try version 0.9.2.' };
  }
  return { name, version, error };
}

function importRelease(form) {
  const draft = parsedPackage(form);
  if (!draft.error) {
    let id = Object.keys(releases).find(key => releases[key].name === draft.name && releases[key].version === draft.version);
    if (!id) {
      id = 'npm-' + draft.name + '@' + draft.version;
      const packageTitle = draft.name.split('/').at(-1).replace(/[-_]/g, ' ');
      releases[id] = {
        ...releases.northline, ...draft, title: packageTitle.replace(/^./, letter => letter.toUpperCase()),
        summary: 'Connect a compatible package for local use in this workspace.',
        publisher: draft.name.startsWith('@') ? draft.name.split('/')[0] : 'npm publisher',
        mark: 'NP', local: true,
      };
      state.customReleases[id] = releases[id];
    }
    draft.id = id;
  }
  state.imports[route.context] = draft;
  go('import');
}

function saveSubmission(form, intent) {
  const metadata = parsedPackage(form);
  const source = String(form.get('source')).trim();
  const notes = String(form.get('notes')).trim();
  const owner = String(form.get('ownership') ?? '');
  const previous = state.draft;
  const draft = { ...metadata, source, notes, ownership: owner, revisionOf: previous?.revisionOf };
  if (!draft.error && metadata.name.startsWith('@platfolio/') && owner === 'manual') {
    draft.error = { title: 'Official attestation required', body: 'Choose npm provenance for a trusted Platfolio release.' };
  }
  if (!draft.error && publisherRecords().some(record => record.name === draft.name && record.version === draft.version)) {
    draft.error = { title: 'This exact version already has a submission', body: 'Open its existing review or publish a new npm version for changed bytes.' };
  }
  if (!draft.error && !source.startsWith('https://')) {
    draft.error = { title: 'Provide an HTTPS source repository', body: 'The reviewer needs the source location to compare it with the npm release.' };
  }
  const sameRelease = previous?.validation && previous.name === draft.name && previous.version === draft.version &&
    previous.source === source && previous.notes === notes && previous.ownership === owner;
  if (intent === 'validate' && !draft.error) draft.validation = true;
  if (intent === 'submit' && !draft.error && sameRelease) {
    const id = draft.name + '@' + draft.version;
    const publisher = draft.name.startsWith('@platfolio/') ? 'Platfolio' :
      draft.name.startsWith('@northline/') ? 'Northline Labs' : draft.name.split('/')[0];
    state.submissions[id] = {
      ...draft, id, publisher, status: 'pending', context: route.context,
      ...(owner === 'manual' ? { challenge: 'platfolio-proof-' + crypto.randomUUID().replaceAll('-', '') } : {}),
    };
    state.draft = null;
    go('submitted', id);
    return;
  }
  if (intent === 'submit' && !draft.error) {
    draft.error = { title: 'Validate the edited release', body: 'Run validation again to submit these exact package and source details.' };
  }
  state.draft = draft;
  go('submit');
}

function reviewSubmission(form, intent) {
  if (route.context !== 'reviewer') return;
  const submission = state.submissions[route.id];
  if (!submission) return;
  if (form.get('expectedStatus') !== submission.status || form.get('expectedDigest') !== releaseDigest(submission)) {
    return go('review', route.id, 'reviewer', 'stale-review');
  }
  const reason = String(form.get('reason')).trim();
  if (!reason) return go('review', route.id, 'reviewer', 'review-note');
  if (intent === 'withdraw' && submission.status === 'approved') {
    if (!form.get('withdrawConfirmed')) return go('review', route.id, 'reviewer', 'withdraw-confirm');
    const release = releases[submission.releaseId];
    state.withdrawn[submission.releaseId] = true;
    const previous = Object.entries(releases).reverse().find(([id, entry]) =>
      id !== submission.releaseId && entry.name === release.name && !state.withdrawn[id] && !entry.local);
    if (previous) delete state.hidden[previous[0]];
    submission.status = 'withdrawn';
  } else if (submission.status === 'pending' && intent === 'changes') {
    submission.status = 'changes';
  } else if (submission.status === 'pending' && intent === 'approve') {
    if (submission.ownership === 'manual' && (!submission.challengeReady || !form.get('publisherConfirmed'))) {
      return go('review', route.id, 'reviewer', 'publisher-proof');
    }
    const official = submission.name.startsWith('@platfolio/');
    if (official && submission.source !== 'https://github.com/fractalsynapse/platfolio') {
      return go('review', route.id, 'reviewer', 'official-proof');
    }
    const previousId = Object.keys(releases).find(id => releases[id].name === submission.name && catalogVisible(id, releases[id]));
    const base = releases[previousId] ?? releases.northline;
    const id = 'catalog-' + submission.id;
    if (previousId) state.hidden[previousId] = true;
    releases[id] = {
      ...base, name: submission.name, version: submission.version, publisher: submission.publisher,
      official, local: false,
    };
    state.customReleases[id] = releases[id];
    submission.releaseId = id;
    submission.status = 'approved';
    submission.verified = true;
  } else {
    return go('review', route.id, 'reviewer', 'stale-review');
  }
  submission.reason = reason;
  go('review', route.id, 'reviewer');
}

root.addEventListener('input', event => {
  if (event.target.id === 'search') {
    filters.query = event.target.value;
    updateCatalog();
  }
});

root.addEventListener('change', event => {
  const { id, value } = event.target;
  if (id === 'appearance') handleTheme(value);
  if (id === 'workspace-section') go(value);
  if (id === 'category' || id === 'publisher') {
    filters[id] = value;
    updateCatalog();
  }
  if (id === 'catalog-target') {
    state.targets[route.context] = value;
    save();
    render();
    document.querySelector('#catalog-target')?.focus();
  }
});

root.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control?.dataset.action === 'theme') handleTheme('next');
  if (control?.dataset.action === 'copy-demo-key') {
    document.querySelector('#key-copy-result').textContent = 'Public key copy simulated';
  }
  if (control?.dataset.action === 'runner-copy') {
    document.querySelector('#runner-copy-result').textContent = 'Copy simulated. The displayed values are examples.';
  }
  if (control?.dataset.action === 'clear') {
    Object.assign(filters, { query: '', category: '', publisher: '' });
    render();
    document.querySelector('#search')?.focus();
  }
  if (control?.dataset.action === 'manage-target') {
    const [id, target] = JSON.parse(control.dataset.id);
    state.targets[route.context] = target;
    go('manage', id);
  }
  if (control?.dataset.action === 'journey-enable') {
    const selected = integrationJourneys[control.dataset.id];
    if (selected) {
      state.targets[route.context] = journeyScope(control.dataset.id);
      const available = packageVersions(releases[selected.provider]);
      const candidate = available.find(([id, option]) => catalogVisible(id, option)) ?? available[0];
      if (candidate) {
        state.resumeJourney = { context: route.context, id: control.dataset.id, provider: candidate[0] };
        go('enable', candidate[0]);
      }
    }
  }
  if (control?.dataset.action === 'revise') {
    const previous = state.submissions[control.dataset.id];
    state.draft = { ...previous, version: '', revisionOf: previous.id, validation: false };
    go('submit');
  }
  root.querySelectorAll('details[open]').forEach(details => {
    if (!details.contains(event.target) || event.target.closest('a')) details.open = false;
  });
});

root.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const menu = event.target.closest('details[open]');
  if (menu) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});

root.addEventListener('submit', event => {
  event.preventDefault();
  const action = event.target.dataset.form;
  const form = new FormData(event.target);
  const intent = event.submitter?.value;
  const id = route.id || 'cloudflare';
  const release = releases[id];
  switch (action) {
    case 'railway-token': {
      const current = route.event ?? 'token';
      const suffix = current.endsWith('-from-app') ? '-from-app' : '';
      const replacing = ['replace', 'wrong-workspace', 'replacement-wrong-type', 'confirm-replacement'].includes(current);
      let next;
      if (intent === 'check') {
        const token = String(form.get('token')).trim();
        if (token === 'workspace-demo') next = replacing ? 'confirm-replacement' : 'confirm';
        else if (replacing && token === 'wrong-workspace-demo') next = 'wrong-workspace';
        else next = replacing ? 'replacement-wrong-type' : 'wrong-type';
      } else if (intent === 'confirm') {
        setConnection('railway', { label: 'Internal Platfolio' });
        next = replacing ? 'replaced' : 'connected';
      } else {
        next = replacing ? 'connected' : 'token';
      }
      go('railway-token', '', route.context, next + suffix);
      break;
    }
    case 'server-runner':
      updateServerRunner(intent, form);
      break;
    case 'enable':
      if (release && canEnable(release)) {
        setActivation(id, String(form.get('target')), true);
        const resume = state.resumeJourney;
        if (resume?.context === route.context && resume.provider === id && String(form.get('target')) === journeyScope(resume.id)) {
          delete state.resumeJourney;
          go('journey', resume.id);
        } else go('manage', id, route.context, 'enabled');
      }
      break;
    case 'dns-provider': {
      const current = String(form.get('current'));
      const candidate = String(form.get('candidate'));
      if (!(current in dnsMethods) || !(candidate in dnsMethods)) break;
      state.dnsReview = { current, candidate };
      go('dns-provider', '', route.context, candidate === 'manual' ? 'manual' : 'review');
      break;
    }
    case 'dns-apply': {
      const current = String(form.get('current'));
      const candidate = String(form.get('candidate'));
      if (!(current in dnsMethods) || !(candidate in dnsMethods)) break;
      state.dnsReview = { current, candidate };
      go('dns-provider', '', route.context, 'check');
      break;
    }
    case 'dns-verify': {
      const candidate = String(form.get('candidate'));
      if (!(candidate in dnsMethods)) break;
      state.domainProvider = candidate;
      go('dns-provider', '', route.context, 'verified');
      break;
    }
    case 'server-key': {
      const action = String(form.get('action'));
      const move = event => go('server-keys', '', route.context, event);
      if (['create', 'import', 'rotate'].includes(action)) {
        state.serverKey = { label: String(form.get('keyLabel')), scope: initialServerKey.scope,
          fingerprint: 'SHA256:example-preview-key', ready: false, replacement: action === 'rotate' };
        move('install');
      } else if (action === 'verify' && state.serverKey) {
        state.serverKey.ready = true;
        move('ready');
      } else if (action === 'retire' && state.serverKey?.ready && state.serverKey.replacement) {
        state.serverKey.replacement = false;
        move('retired');
      }
      break;
    }
    case 'login-demo':
      go('github-login', '', route.context, 'return-failed');
      break;
    case 'journey-access':
      go('journey', id, route.context, form.get('resource') === 'expected' ? 'review' : 'scope-mismatch');
      break;
    case 'switch-version': {
      const pin = release && recordedPin(release);
      if (route.event !== 'readiness-failed' && pin?.activation.enabled && pin.id !== id && canEnable(release)) {
        const result = route.event === 'rollback' && pin.activation.previousId === id ? 'restored' : 'updated';
        setActivation(id, currentTarget(), true);
        go('manage', id, route.context, result);
      }
      break;
    }
    case 'disconnect-provider':
      setConnection(id, undefined);
      go('manage', id, route.context, 'disconnected');
      break;
    case 'disable':
      setActivation(id, currentTarget(), false);
      go('manage', id, route.context, 'disabled');
      break;
    case 'import':
      importRelease(form);
      break;
    case 'connect': {
      const resource = String(form.get('resource'));
      const domainsTask = connectionDestination(id) === 'domains';
      if (domainsTask && resource !== 'example.net') return go('connect', id, route.context, 'wrong-zone');
      setConnection(id, { label: resource });
      go(domainsTask ? 'domains' : 'connected', id);
      break;
    }
    case 'apply-domain':
      setConnection(id, { ...getConnection(id), domain: 'starter.example.net' });
      go('domain-verified', id);
      break;
    case 'submission':
      saveSubmission(form, intent);
      break;
    case 'publisher-proof': {
      const submission = state.submissions[id];
      if (submission?.context === route.context && submission.ownership === 'manual' && submission.status === 'pending') {
        submission.challengeReady = true;
        go('submitted', id);
      }
      break;
    }
    case 'review':
      reviewSubmission(form, intent);
      break;
  }
});

document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  document.querySelector('#main').focus();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
window.addEventListener('hashchange', () => render(true));
render();

document.querySelector('#railway-token-review').hidden = !railwayTokenReview;
