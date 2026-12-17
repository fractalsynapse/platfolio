const root = document.querySelector('#app');
const storageKey = 'platfolio-integration-marketplace-preview-v1';
const defaultState = {
  activations: {}, connections: {}, targets: {}, imports: {}, customReleases: {},
  submissions: {}, draft: null, hidden: {}, theme: 'system',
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
  const [hash, query] = (location.hash.slice(1) || 'hub/catalog').split('?');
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
  if (exact || route.context !== 'spoke' || !workspace?.enabled) return exact;
  const hasOverride = Object.entries(activations).some(([otherId, otherScopes]) =>
    otherId !== id && releases[otherId]?.name === releases[id]?.name && Object.hasOwn(otherScopes, target));
  return hasOverride ? undefined : workspace;
}

function getConnection(id) {
  return state.connections[route.context]?.[id]?.[currentTarget()];
}

function setActivation(id, target, enabled) {
  state.activations[route.context] ??= {};
  if (enabled) {
    for (const [previousId, scopes] of Object.entries(state.activations[route.context])) {
      if (previousId !== id && releases[previousId]?.name === releases[id]?.name && scopes[target]) {
        scopes[target].enabled = false;
      }
    }
  }
  state.activations[route.context][id] ??= {};
  state.activations[route.context][id][target] = { target, enabled };
  state.targets[route.context] = target;
}

function setConnection(id, connection) {
  state.connections[route.context] ??= {};
  state.connections[route.context][id] ??= {};
  state.connections[route.context][id][currentTarget()] = connection;
}

function canEnable(release) {
  if (route.context === 'spoke') return true;
  const hub = contexts[route.context].kind === 'hub';
  return hub && release.official && release.hub === true;
}

function catalogVisible(id, release) {
  return !state.hidden[id] && !release.local;
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : state.theme;
  document.querySelector('#appearance').value = state.theme;
}

function render(focus = false) {
  route = parseRoute();
  const reviewer = route.context === 'reviewer';
  const id = Object.hasOwn(releases, route.id) ? route.id : 'cloudflare';
  const release = releases[id];
  let view;
  if (reviewer) {
    view = route.view === 'review' ? review(state.submissions[route.id]) : queue();
  } else {
    const views = {
      catalog, platforms, installed,
      journeys: journeyDirectory,
      journey: integrationJourney,
      'workspace-domains': workspaceDomainJourney,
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
  root.innerHTML = contextShell(view);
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
  const draft = { ...metadata, source, notes, ownership: owner };
  if (!draft.error && !source.startsWith('https://')) {
    draft.error = { title: 'Provide an HTTPS source repository', body: 'The reviewer needs the source location to compare it with the npm release.' };
  }
  const previous = state.draft;
  const sameRelease = previous?.validation && previous.name === draft.name && previous.version === draft.version &&
    previous.source === source && previous.notes === notes && previous.ownership === owner;
  if (intent === 'validate' && !draft.error) draft.validation = true;
  if (intent === 'submit' && !draft.error && sameRelease) {
    const id = draft.name + '@' + draft.version;
    const publisher = draft.name.startsWith('@platfolio/') ? 'Platfolio' :
      draft.name.startsWith('@northline/') ? 'Northline Labs' : draft.name.split('/')[0];
    state.submissions[id] = { ...draft, id, publisher, status: 'pending', context: route.context };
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
  const submission = state.submissions[route.id];
  if (!submission || submission.status !== 'pending') return;
  if (intent === 'changes') {
    const reason = String(form.get('reason')).trim();
    if (!reason) return go('review', route.id, 'reviewer', 'review-note');
    submission.status = 'changes';
    submission.reason = reason;
  } else {
    if (submission.ownership === 'manual' && !form.get('publisherConfirmed')) {
      return go('review', route.id, 'reviewer', 'publisher-proof');
    }
    const official = submission.name.startsWith('@platfolio/');
    const previousId = Object.keys(releases).find(id => releases[id].name === submission.name && !state.hidden[id]);
    const base = releases[previousId] ?? releases.northline;
    const id = submission.name === '@northline/dns' ? 'northline-next' : 'catalog-' + submission.id;
    if (previousId) state.hidden[previousId] = true;
    releases[id] = {
      ...base, name: submission.name, version: submission.version, publisher: submission.publisher,
      official, local: false,
    };
    state.customReleases[id] = releases[id];
    submission.releaseId = id;
    submission.status = 'approved';
  }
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
  if (control?.dataset.action === 'clear') {
    Object.assign(filters, { query: '', category: '', publisher: '' });
    render();
    document.querySelector('#search')?.focus();
  }
  if (control?.dataset.action === 'manage-target') {
    const [id, target] = JSON.parse(control.dataset.id);
    state.targets[route.context] = target;
    go('detail', id);
  }
  if (control?.dataset.action === 'revise') {
    state.draft = { ...state.submissions[control.dataset.id], validation: false };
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
    case 'enable':
      if (release && canEnable(release)) {
        setActivation(id, String(form.get('target')), true);
        go('detail', id);
      }
      break;
    case 'disable':
      setActivation(id, currentTarget(), false);
      go('detail', id);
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
