function path(view, id = '', context = route.context) {
  return `#${railwayTokenReview ? railwayTokenReviewPrefix : ''}${context}/${view}${id ? '/' + encodeURIComponent(id) : ''}`;
}

function link(view, label, options = {}) {
  const { id, context, kind, glyph, current } = options;
  const event = options.event ?? (!context && route.context === 'public' && route.event === 'spoke' &&
    ['catalog', 'detail', 'choose'].includes(view) ? 'spoke' : '');
  return `<a href="${path(view, id, context)}${event ? '?event=' + encodeURIComponent(event) : ''}"${kind ? ` class="button ${kind}"` : ''}${current ? ' aria-current="page"' : ''}>${glyph ? icon(glyph) : ''}${escapeText(label)}</a>`;
}

function button(action, label, kind = '', id = '') {
  return `<button class="button ${kind}" type="button" data-action="${action}" data-id="${escapeText(id)}">${escapeText(label)}</button>`;
}

function status(label, tone = '', glyph = '') {
  return `<span class="status ${tone}">${glyph ? icon(glyph, 13) : ''}${escapeText(label)}</span>`;
}

function notice(tone, title, text = '') {
  const glyph = { success: 'check', attention: 'warning', danger: 'warning' }[tone] || 'info';
  return `<div class="notice ${tone}">${icon(glyph)}<div><strong>${escapeText(title)}</strong>${text ? `<p>${escapeText(text)}</p>` : ''}</div></div>`;
}

const marks = {
  railway: ['railway-logo-light.webp', 'railway-logo-dark.webp'],
  github: ['github-mark-light.svg', 'github-mark-dark.svg'],
  cloudflare: ['cloudflare-lockup.png'],
  codex: ['codex-lockup-light.svg', 'codex-lockup-dark.svg'],
};

function providerArtwork(name) {
  const [light, dark] = marks[name] ?? [];
  if (!light) return escapeText(name);
  const file = (source, theme) => `<img class="provider-${theme}" src="../../assets/${source}" alt="">`;
  return file(light, dark ? 'light' : 'any') + (dark ? file(dark, 'dark') : '');
}

function logo(release, size = '') {
  const wordmark = ['cloudflare', 'codex'].includes(release.mark);
  return `<span aria-hidden="true" class="mark ${release.tint ?? ''} ${size} ${wordmark ? 'provider-wordmark' : ''} ${release.mark === 'cloudflare' ? 'provider-on-white' : ''}">${providerArtwork(release.mark)}</span>`;
}

function facts(items) {
  return `<dl class="facts">${items.map(([label, value]) =>
    `<div><dt>${escapeText(label)}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function section(title, content) {
  return `<section class="section"><h2>${escapeText(title)}</h2>${content}</section>`;
}

function header(title, subtitle, actions = '', badge = '') {
  return `<div class="pagehead"><div class="heading"><div class="titleline"><h1>${escapeText(title)}</h1>${badge}</div>
    ${subtitle ? `<p>${escapeText(subtitle)}</p>` : ''}</div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
}

function catalogueTabs(active) {
  return `<nav class="tabs" aria-label="Marketplace section">
    ${link('platforms', 'Platforms', { current: active === 'platforms' })}
    ${link('catalog', 'Integrations', { current: active === 'catalog' })}
    ${route.context !== 'public' ? link('installed', 'Installed', { current: active === 'installed' }) : ''}
  </nav>`;
}

function contextShell(body) {
  const context = contexts[route.context];
  const publicView = context.kind === 'public';
  const admin = context.kind === 'reviewer';
  const publishing = ['publishing', 'submit', 'submitted'].includes(route.view);
  const spokeTask = context.kind === 'spoke' && route.view === 'journey';
  const supporting = spokeTask && route.id === 'codex-worker';
  const connecting = ['connections', 'connected', 'railway-token'].includes(route.view) ||
    context.kind === 'hub' && ['workspace-domains', 'journey', 'server-runners'].includes(route.view);
  const apps = (spokeTask && !supporting) || context.kind === 'spoke' &&
    ['domains', 'domain-review', 'domain-verified', 'workspace-domains'].includes(route.view);
  const sideItems = admin ? [
    ['Review queue', 'queue', 'shield', true],
  ] : [
    ...(context.kind === 'spoke' ? [['Apps', 'domains', 'apps', apps], ['Support', 'journeys', 'connections', supporting]] : []),
    ['Marketplace', 'catalog', 'marketplace', !publishing && !connecting && !apps && !supporting],
    ['Publishing', 'publishing', 'publish', publishing],
    ['Connections', 'connections', 'connections', connecting],
  ];
  const choices = Object.entries(contexts).map(([key, value]) => link(key === 'reviewer' ? 'queue' : 'catalog',
    key === 'hub' ? 'Hub · Fractal Synapse' : key === 'hub-alt' ? 'Hub · Product Engineering' : value.name,
    { context: key, current: key === route.context })).join('');
  const nav = sideItems.map(([label, view, glyph, current]) => link(view, label, { glyph, current })).join('');
  return `<header class="topbar"><div class="wrap"><div class="brandmenu">
    <details class="scope"><summary aria-label="Navigation" title="Navigation"><span class="platfolio-ring" aria-hidden="true"></span>${icon('menu', 13)}</summary>
      <nav class="menu" aria-label="Global navigation">${publicView ? link('platforms', 'Marketplace') + link('catalog', 'Integrations') : nav}</nav>
    </details><a href="${path(admin ? 'queue' : 'catalog')}" class="brand" aria-label="Platfolio marketplace"><span class="platfolio-wordmark"></span></a>
    ${context.kind !== 'spoke' ? '<span class="pill">Hub</span>' : ''}
  </div>
  ${publicView ? `<nav class="topnav" aria-label="Public navigation">${link('platforms','Marketplace',{current:true})}</nav>` : ''}
  <div class="toptools">
    <button class="iconbutton" aria-label="Change theme" title="Change theme" data-action="theme">${icon('theme', 18)}</button>
    <details class="scope">
      <summary aria-label="Switch preview context" title="Switch preview context">
        ${publicView ? icon('connections', 18) : '<img class="avatar" src="../../assets/profile-adrianwebb.webp" alt="">'}
        <span class="scope-label">${escapeText(context.name)}</span>${icon('arrows', 15)}
      </summary>
      <div class="menu right"><small>Preview context</small>${choices}</div>
    </details>
  </div></div></header>
  ${publicView ? '' : `<div class="context"><div class="wrap">
    <nav class="crumb" aria-label="Breadcrumb">${link(admin ? 'queue' : 'catalog', admin ? 'Administration' : 'Your workspaces')} <span aria-hidden="true">/</span> ${escapeText(context.team)}</nav>
    <div class="team-line"><span class="team-icon" aria-hidden="true">${context.initials}</span><div><strong>${escapeText(context.team)}</strong><br><small>${escapeText(context.subtitle)}</small></div></div>
  </div></div>`}
  <div class="workspace ${publicView ? 'public' : ''}"><div class="wrap">${publicView ? '' : `
    <nav class="sidebar" aria-label="Workspace sections"><h2>${admin ? 'Administration' : 'Workspace'}</h2>${nav}</nav>
    <label class="section-select field"><span id="workspace-section-label">${admin ? 'Administration section' : 'Workspace section'}</span><select id="workspace-section" aria-labelledby="workspace-section-label">${sideItems.map(([label, view, glyph, current]) => `<option value="${view}"${current ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`}
    <main class="page" id="main" tabindex="-1">${body}</main></div></div>
  <footer class="footer"><div class="wrap"><span>Platfolio · Design preview</span><label class="footer-theme">Appearance
    <select id="appearance"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select>
  </label></div></footer>`;
}

function badge(release) {
  return release.official ? status('Official', 'success', 'shield') :
    release.local ? status('Local package', 'attention') : status('Community', 'info');
}

function catalogRole() {
  return route.context === 'public' ? route.event === 'spoke' ? 'spoke' : 'hub' : contexts[route.context].kind;
}

function supportsCatalog(release) {
  const role = catalogRole();
  return role === 'spoke' || role === 'hub' && release.official && release.hub;
}

function releasableCapabilities(release) {
  const role = catalogRole();
  return release.capabilities.filter(([, , targets = ['spoke']]) => targets.includes(role));
}

function card(id, release) {
  const activation = getActivation(id);
  return `<article class="card"><div class="card-top">${logo(release)}${badge(release)}</div>
    <div><h2>${link('detail', release.title, { id })}</h2><code>${escapeText(release.name)}</code></div>
    <p>${escapeText(catalogRole() === 'hub' ? releasableCapabilities(release)[0]?.[1] : release.summary)}</p><div class="card-bottom">
    <small>${escapeText(release.category)}</small>
    ${activation?.enabled ? status('Enabled', 'success', 'check') : `<small>v${escapeText(release.version)}</small>`}
    </div></article>`;
}

function catalogCategories(release) {
  const hub = catalogRole() === 'hub';
  const extra = hub && release.name === '@platfolio/github' ? ['Identity'] : hub ? [] : release.categories ?? [];
  return [release.category, ...extra];
}

function catalogResults() {
  const matches = Object.entries(releases).filter(([id, release]) => {
    const known = catalogVisible(id, release) && supportsCatalog(release);
    const details = releasableCapabilities(release).flatMap(([name, summary]) => [name, summary]);
    const text = [release.title, release.name, release.publisher, ...details].join(' ').toLowerCase();
    return known && text.includes(filters.query.trim().toLowerCase()) &&
      (!filters.category || catalogCategories(release).includes(filters.category)) &&
      (!filters.publisher || filters.publisher === (release.official ? 'official' : 'community'));
  });
  return `<div class="results-line"><small role="status">${matches.length} integration${matches.length === 1 ? '' : 's'}</small>
    ${filters.query || filters.category || filters.publisher ? '<button type="button" class="text-button" data-action="clear">Clear filters</button>' : ''}</div>
    ${matches.length ? `<div class="grid">${matches.map(args => card(...args)).join('')}</div>` :
      '<div class="panel panel-pad">No integrations match these filters.</div>'}`;
}

function catalog() {
  const context = contexts[route.context];
  const present = new Set(Object.entries(releases)
    .filter(([id, release]) => catalogVisible(id, release) && supportsCatalog(release))
    .flatMap(([, release]) => catalogCategories(release)));
  const availableCategories = categories.filter(category => present.has(category));
  const importAction = context.kind === 'spoke' ? link('import', 'Add from npm', { kind: 'primary', glyph: 'box' }) : '';
  return header('Marketplace', 'Find platforms to deploy and integrations to use in Platfolio.', importAction) +
    catalogueTabs('catalog') +
    `${context.kind === 'public' ? `<nav class="tabs" aria-label="Browse integrations for">
      ${link('catalog', 'Hub', { event: 'hub', current: catalogRole() === 'hub' })}
      ${link('catalog', 'Private workspaces', { event: 'spoke', current: catalogRole() === 'spoke' })}</nav>` : ''}
    <div class="stack">${notice('info', context.kind === 'spoke' ? 'Available in this workspace' : context.kind === 'hub' ? 'Available on this hub' : 'Browse approved integrations',
      context.kind === 'spoke' ? 'Browse reviewed releases or validate any compatible npm package for local use.' :
      context.kind === 'hub' ? 'This catalog shows approved Platfolio integrations that can run on the hub.' :
      'Check each listing for the installations and capabilities it supports.')}
    <section class="section" aria-labelledby="integration-list"><div class="section-heading"><h2 id="integration-list">Browse integrations</h2>${targetSelector()}</div>
    <div class="toolbar">
      <label class="search">${icon('search')}<input type="search" aria-label="Search integrations" id="search" placeholder="Search by name, package or publisher" value="${escapeText(filters.query)}"></label>
      <select id="category" aria-label="Category"><option value="">All categories</option>${availableCategories.map(category =>
        `<option${filters.category === category ? ' selected' : ''}>${escapeText(category)}</option>`).join('')}</select>
      <select id="publisher" aria-label="Publisher"><option value="">All publishers</option><option value="official"${filters.publisher === 'official' ? ' selected' : ''}>Official</option>
      <option value="community"${filters.publisher === 'community' ? ' selected' : ''}>Community</option></select>
    </div><div id="results">${catalogResults()}</div></section>
    <div class="actions">${context.kind === 'public' ? '' : link('journeys', 'Explore integration tasks', { kind: 'secondary' })}
    ${link('submit', 'Submit an npm release for review', { context: context.kind === 'public' ? 'hub' : route.context })}</div></div>`;
}

function targetSelector() {
  if (route.context !== 'spoke') return '';
  return `<label class="scope-field"><span id="platform-picker-label">Platform</span>
    <select id="catalog-target" aria-labelledby="platform-picker-label">${['Starter Web', 'Starter Worker', 'Entire workspace'].map(target =>
      `<option${currentTarget() === target ? ' selected' : ''}>${target}</option>`).join('')}</select></label>`;
}

function platforms() {
  return header('Marketplace', 'Find a platform to deploy or an integration to use in your workspace.') + catalogueTabs('platforms') +
    section('Browse platforms', `<div class="grid">${[
      ['Starter Web', 'Starter template', 'marketplace-starter.webp'],
      ['Shared Identity', 'Shared service', 'marketplace-identity.webp'],
      ['Workspace Notes', 'Hosted application', 'marketplace-hosted.webp'],
    ].map(([name, kind, asset]) => `<div class="card platform-card"><img src="../../assets/${asset}" alt=""><h3>${name}</h3><small>${kind}</small></div>`).join('')}</div>`);
}

function installed() {
  const records = Object.entries(state.activations[route.context] ?? {}).flatMap(([id, scopes]) =>
    Object.values(scopes).filter(activation => !activation.superseded).map(activation => ({ id, release: releases[id], activation })));
  const action = route.context === 'spoke' ? link('import', 'Add from npm', { kind: 'primary', glyph: 'box' }) : link('catalog', 'Browse integrations', { kind: 'primary' });
  return header('Marketplace', 'Manage the integration releases in this scope.', action) + catalogueTabs('installed') +
    section('Installed integrations', records.length ? `<div class="panel divided">${records.map(({ id, release, activation }) => {
      return `<div class="record"><div class="record-description">${logo(release)}<div><h3>${escapeText(release.title)}</h3>
      <p><code>${escapeText(release.name)}@${escapeText(release.version)}</code> · ${escapeText(activation.target)}</p></div></div>
      <div class="record-evidence">${activation.enabled && contexts[route.context].kind === 'hub' && state.withdrawn[id] ? status('Approval withdrawn', 'attention') : activation.enabled ? status('Enabled', 'success', 'check') : status('Disabled')}
      ${button('manage-target', 'Manage', 'secondary', JSON.stringify([id, activation.target]))}</div></div>`;
    }).join('')}</div>` : `<div class="panel panel-pad stack"><p>No integrations are installed in this scope.</p><div>${link('catalog', 'Browse integrations', { kind: 'secondary' })}</div></div>`);
}

function detail(release, id) {
  const activation = getActivation(id);
  if (catalogRole() === 'hub' && !supportsCatalog(release)) {
    if (route.context === 'public') return header('Available in private workspaces',
      'Switch the public catalog to private workspaces to view this integration.',
      link('catalog', 'Browse private workspace integrations', { event: 'spoke', kind: 'primary' }));
    return header('Integration unavailable on this hub', 'Browse integrations that can run on this hub team.',
      link('catalog', 'Browse hub integrations', { kind: 'primary' })) +
      notice('info', 'Private workspace integrations', 'Open the marketplace inside your private workspace to find integrations available there.');
  }
  const isPublic = route.context === 'public';
  const blocked = !canEnable(release, id) && !isPublic;
  const canConnect = activation?.enabled;
  const tasks = Object.entries(integrationJourneys).filter(([, example]) =>
    releases[example.provider]?.name === release.name && (example.context === catalogRole()));
  const firstTask = tasks.find(([, example]) => example.context === contexts[route.context].kind);
  const firstSpokeTask = tasks.find(([, example]) => example.context === 'spoke');
  let mainAction = '';
  if (isPublic) mainAction = link('choose', 'Choose where to use', { id, kind: 'primary' });
  else if (blocked && firstSpokeTask) mainAction = link('journey', 'Open private workspace', { id: firstSpokeTask[0], context: 'spoke', kind: 'primary' });
  else if (canConnect && firstTask) mainAction = link('journey', firstTask[1].label, { id: firstTask[0], kind: 'primary' });
  else if (canConnect) mainAction = link(connectionDestination(id), connectionLabel(id), { id, kind: 'primary' });
  else if (!blocked) mainAction = link('enable', activation ? 'Review re-enable' : 'Review enable', { id, kind: 'primary' });
  const inherited = canConnect && activation.target !== currentTarget();
  const otherAction = !canConnect ? '' : inherited ?
    button('manage-target', 'Manage workspace activation', 'secondary', JSON.stringify([id, activation.target])) :
    link('manage', 'Manage integration', { id, kind: 'secondary' });
  const topNotice = blocked ? notice('info', 'Use in a private workspace',
    release.official ? 'This capability runs in the private workspace where you use it.'
      : 'Hub teams can enable approved @platfolio releases. This community package can run in a compatible spoke.') :
    canConnect ? notice('success', `Enabled for ${activation.target}`,
      getConnection(id) ? 'The provider connection is available to eligible tasks in this scope.' : 'Connect a provider account before using capabilities that need access.') :
      activation ? notice('info', 'Integration disabled', 'New operations cannot use this integration. Its release pin and connection records are retained.') : '';
  return `<nav class="crumb eyeline" aria-label="Marketplace breadcrumb">${link('catalog', 'Marketplace')} / ${link('catalog', 'Integrations')} / ${escapeText(release.title)}</nav>
    <div class="pagehead"><div class="detailhead">${logo(release, 'large')}<div class="heading"><div class="titleline"><h1>${escapeText(release.title)}</h1>${badge(release)}</div>
      <p><code>${escapeText(release.name)}</code> · ${escapeText(release.publisher)}</p></div></div><div class="actions">${mainAction}${otherAction}</div></div>
    <div class="split"><div class="stack">${targetSelector()}${topNotice}
      <p>${escapeText(release.summary)}</p>
      ${section('Capabilities', capabilityRows(release, catalogRole()))}
      ${release.name === '@platfolio/github' && !isPublic ? section('Platfolio sign-in', `<div class="panel panel-pad stack"><p>Configure the GitHub identity provider for this installation.</p><div>${link('github-sso', 'Manage GitHub sign-in', { kind: 'secondary' })}</div></div>`) : ''}
      ${tasks.length ? section('Start a task', `<div class="panel divided">${tasks.map(([task, example]) =>
        `<div class="record"><div><h3>${link('journey', example.label, { id: task, context: example.context })}</h3>
          <p>${example.context === 'hub' ? 'Hub team' : 'Private workspace'}</p></div></div>`).join('')}</div>`) : ''}
      ${section('Release details', `<div class="panel panel-pad">${facts([
        ['Version', `<code>${escapeText(release.version)}</code>`],
        ['Bundle digest', `<code>${releaseDigest(release)}</code>`],
        ['Review status', release.official ? 'Approved official package' : release.local ? 'Validated by this workspace' : 'Approved for spokes'],
      ])}</div>`)}
    </div><aside class="panel panel-pad" aria-label="Package and scope"><h2>Integration details</h2>${facts([
      ['Publisher', escapeText(release.publisher)], ['Category', escapeText(release.category)],
      ['Package source', 'npm'], ['Available on', release.hub ? 'Hub and private workspaces' : 'Private workspaces'],
      ['Current team', escapeText(contexts[route.context].team ?? 'Choose a team to enable')],
      ['Connection scope', escapeText(release.scope)],
    ])}</aside></div>`;
}

function chooseScope(release, id) {
  const choices = release.hub ? ['hub', 'hub-alt', 'spoke'] : ['spoke'];
  return header(`Choose where to enable ${release.title}`, 'Select a team or private workspace you own.') +
    section('Eligible destinations', `<div class="panel divided">${choices.map(key => {
      const context = contexts[key];
      return `<div class="record"><div><h3>${escapeText(context.name)}</h3><p>${escapeText(context.subtitle)}</p></div>
        ${link('enable', 'Review enable', { id, context: key, kind: 'secondary' })}</div>`;
    }).join('')}</div>`) + `<p class="detail-tools">${link('detail', 'Back to integration', { id })}</p>`;
}

function capabilityRows(release, selectedRole) {
  const capabilities = release.capabilities.map(([name, purpose, roles = ['spoke']]) => ({ name, purpose, roles }));
  return `<div class="panel divided">${capabilities.filter(({ roles }) => !selectedRole || roles.includes(selectedRole)).map(({ name, purpose, roles }) =>
    `<div class="record"><div><h3>${escapeText(name)}</h3><p>${escapeText(purpose)}</p></div>
      ${status(roles.length > 1 ? 'Hub and spoke' : roles[0] === 'hub' ? 'Hub' : 'Spoke')}</div>`).join('')}</div>`;
}

function enable(release, id) {
  if (!canEnable(release, id)) return detail(release, id);
  const spoke = route.context === 'spoke';
  const scope = currentTarget();
  return `<nav class="crumb eyeline" aria-label="Marketplace breadcrumb">${link('catalog', 'Marketplace')} / ${link('detail', release.title, { id })} / Enable</nav>` +
    header(`Enable ${release.title}`, `${release.name}@${release.version} · Review capabilities and activation scope.`) +
    `<div class="split"><form class="stack" data-form="enable">
      ${section('Activation scope', spoke ?
        `<div class="panel panel-pad"><label class="field"><span id="platform-label">Hosted platform</span><select name="target" aria-labelledby="platform-label" aria-describedby="platform-help">
        <option${scope === 'Starter Web' ? ' selected' : ''}>Starter Web</option>
        <option${scope === 'Starter Worker' ? ' selected' : ''}>Starter Worker</option>
        <option${scope === 'Entire workspace' ? ' selected' : ''}>Entire workspace</option>
        </select><small id="platform-help">Platform scope applies to its eligible environments.</small></label></div>` :
        `<div class="panel panel-pad"><strong>${escapeText(scope)}</strong><p>Hub team · Team-wide activation</p><input type="hidden" name="target" value="${escapeText(scope)}"></div>`)}
      ${section('Requested capabilities', capabilityRows(release, contexts[route.context].kind))}
      ${notice('info', 'Provider access is a separate step', 'Connect an account or resource from the task where you need it. Credentials are scoped to the connection.')}
      <div class="actions form-actions"><button class="button primary" type="submit">Enable ${escapeText(release.title)}</button>${link('detail', 'Cancel', { id, kind: 'secondary' })}</div>
    </form><aside class="panel panel-pad"><h2>Release to enable</h2>${facts([
      ['Package', `<code>${escapeText(release.name)}</code>`], ['Version', `<code>${escapeText(release.version)}</code>`],
      ['Bundle digest', `<code>${releaseDigest(release)}</code>`],
      ['Validation', release.official ? 'Approved official release' : release.local ? 'Manifest and compatibility verified' : 'Catalog review and compatibility verified'],
      ['Provider endpoint', escapeText(release.destination)],
      ['Execution', release.official ? 'Trusted installation runtime' : 'Isolated integration runner'],
      ['Provider authorization', 'Separate from package activation'],
    ])}</aside></div>`;
}

function importPreview() {
  const draft = state.imports[route.context] ?? {};
  const error = draft.error;
  const candidate = draft.id && releases[draft.id];
  return header('Add from npm', 'Validate an exact npm release for this private workspace.') +
    `<div class="split"><div class="stack">
      <form class="panel panel-pad fields" data-form="import">
        <label class="field">Package name<input name="package" placeholder="@publisher/package" value="${escapeText(draft.name)}" required spellcheck="false"></label>
        <label class="field"><span id="import-version-label">Exact version</span><input name="version" placeholder="1.2.0" value="${escapeText(draft.version)}" required spellcheck="false" aria-labelledby="import-version-label" aria-describedby="import-version-help"><small id="import-version-help">Enter a version such as 1.2.0.</small></label>
        <div class="actions"><button class="button ${candidate ? 'secondary' : 'primary'}" type="submit">Validate package</button>${link('catalog', 'Cancel', { kind: 'secondary' })}</div>
      </form>
      ${error ? notice('attention', error.title, error.body) : ''}
      ${candidate ? `${notice('success', 'Package validated', 'The declared entry point, SDK compatibility and package integrity passed.')}<div class="panel panel-pad stack">
        <div class="record-description">${logo(candidate)}<div><h2>${escapeText(candidate.title)}</h2><code>${escapeText(candidate.name)}@${escapeText(candidate.version)}</code></div></div>
        <div class="actions">${link('enable', 'Review enable', { id: draft.id, kind: 'primary' })}</div></div>` : ''}
    </div><aside class="panel panel-pad"><h2>Workspace policy</h2><p>Packages can come from any npm publisher. A compatible package can be enabled locally after validation and owner review.</p>
    ${facts([['Scope', escapeText(contexts[route.context].name)], ['Community execution', 'Isolated integration runner'], ['Marketplace listing', 'Optional']])}</aside></div>`;
}

function disable(release, id) {
  const activation = getActivation(id);
  if (!activation?.enabled) return detail(release, id);
  const target = currentTarget();
  const affected = Object.values(integrationJourneys).filter(example => releases[example.provider]?.name === release.name && example.context === contexts[route.context].kind);
  const connection = getConnection(id);
  const impact = connection ? connection.label : 'No active provider connections';
  return header(`Disable ${release.title}`, 'Review which tasks lose access before disabling the package.') +
    `<div class="split"><form class="stack" data-form="disable">
      ${notice('attention', 'New operations will stop using this integration', 'In-flight work can finish with its current release. Tasks that need this capability will need another integration or a re-enable.')}
      ${section('Affected resources', `<div class="panel divided">
        <div class="record"><div><h3>${escapeText(target)}</h3><p>${route.context === 'spoke' ? 'Hosted platform · This private workspace' : 'Hub team activation'}</p></div>${status('Integration access ends', 'attention')}</div>
        <div class="record"><div><h3>${escapeText(impact)}</h3><p>${connection ? 'Saved connection retained for re-enable or separate revocation' : 'No saved provider connection in this scope'}</p></div></div>
        ${affected.map(example => `<div class="record"><h3>${escapeText(example.label)}</h3>${status('New calls stop', 'attention')}</div>`).join('')}
        ${connection?.domain ? `<div class="record"><div><h3>${escapeText(connection.domain)}</h3><p>Existing DNS records remain. Automated DNS changes stop.</p></div>${status('DNS automation stops', 'attention')}</div>` : ''}
      </div>`)}
      <label class="confirm"><input type="checkbox" required> <span>I reviewed the affected resources and want to disable this integration.</span></label>
      <div class="actions form-actions"><button class="button danger" type="submit">Disable ${escapeText(release.title)}</button>${link('detail', 'Cancel', { id, kind: 'secondary' })}</div>
      </form><aside class="panel panel-pad"><h2>Release to disable</h2>${facts([
        ['Package', `<code>${escapeText(release.name)}@${escapeText(release.version)}</code>`], ['Activation scope', escapeText(target)],
        ['Retained', 'Release pin, audit history and provider connection records'],
      ])}</aside></div>`;
}
