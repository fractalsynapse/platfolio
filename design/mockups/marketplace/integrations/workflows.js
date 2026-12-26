function connectionDestination(id) {
  return route.context === 'spoke' && ['cloudflare', 'northline', 'northline-next'].includes(id) ? 'domains' : 'connections';
}

function connectionLabel(id) {
  if (connectionDestination(id) === 'domains') return getConnection(id)?.domain ? 'Open app domains' : 'Use in app domains';
  return 'Open connections';
}

function connections() {
  if (contexts[route.context].kind === 'hub') return hubConnections();
  const active = Object.entries(releases).filter(([id]) => getActivation(id)?.enabled);
  return header('Connections', 'Authorize specific accounts or resources for enabled integrations.', link('catalog', 'Browse integrations', { kind: 'primary' })) +
    section('Connected providers', active.length ? `<div class="panel divided">${active.map(([id, release]) => {
      const connection = getConnection(id);
      return `<div class="record"><div class="record-description">${logo(release)}<div><h3>${escapeText(release.title)}</h3>
        <p>${escapeText(connection?.label ?? release.scope)}</p></div></div><div class="record-evidence">${connection ? status('Verified', 'success', 'check') : status('Needs connection', 'attention')}
        ${railwayTokenReview && id === 'railway' ? refinementLink('railway-token', connection ? 'connected' : 'token',
          connection ? 'View connection' : 'Connect Railway', 'secondary') :
          link(connection ? 'connected' : 'connect', connection ? 'View connection' : 'Connect ' + release.title, { id, kind: 'secondary' })}</div></div>`;
    }).join('')}</div>` : `<div class="panel panel-pad"><p>Choose a task to connect its provider or reuse an existing grant.</p>
      <div>${link('journeys', 'Choose a task', { kind: 'secondary' })}</div></div>`);
}

function connect(release, id) {
  if (!getActivation(id)?.enabled) return detail(release, id);
  const dns = connectionDestination(id) === 'domains';
  const target = dns ? 'starter.example.net' : release.title === 'GitHub' ? 'Starter Web repository' : release.scope;
  return header(`Connect ${release.title}`, 'Review the provider resource and the permissions to authorize.') +
    `<div class="split"><form class="stack" data-form="connect">
      ${section('Provider resource', `<div class="panel panel-pad fields">
        <label class="field"><span id="resource-label">${dns ? 'DNS zone' : 'Selected resource'}</span>
          <select name="resource" aria-labelledby="resource-label"><option>${dns ? 'example.net' : escapeText(target)}</option>
          ${dns ? '<option>example.org</option>' : ''}</select>
        </label><small>${dns ? 'The zone must contain the domain in your current task.' : 'The provider grants access only to the selected resource.'}</small>
      </div>`)}
      ${section('Requested access', `<div class="panel panel-pad"><strong>${dns ? 'Read and update DNS records' : release.title === 'GitHub' ? 'Read selected repository and workflow results' : escapeText(release.capabilities[0][0])}</strong>
        <p>${dns ? 'Scoped to the selected zone. The connection can be reused by eligible apps.' : 'Additional capabilities can be connected separately.'}</p></div>`)}
      ${route.event === 'wrong-zone' ? notice('attention', 'This zone does not cover starter.example.net', 'Choose the example.net zone to continue in Domains.') : ''}
      <div class="actions form-actions"><button class="button primary" type="submit">Authorize ${escapeText(release.title)}</button>
      ${link(dns ? 'domains' : 'connections', 'Cancel', { id, kind: 'secondary' })}</div>
    </form><aside class="panel panel-pad"><h2>Connection scope</h2>${facts([
      ['Installation', escapeText(contexts[route.context].name)],
      ['Authorized task', dns ? 'Starter Web · Production · Domains' : 'Team connections'],
      ['Returns to', dns ? 'App domains' : 'Connection details'], ['Credential custody', 'Installation Vault'],
    ])}</aside></div>`;
}

function connected(release, id) {
  const connection = getConnection(id);
  if (!connection) return connect(release, id);
  return header(`${release.title} connection`, connection.label, link('connections', 'Back to connections', { kind: 'secondary' }), status('Verified', 'success', 'check')) +
    `<div class="readable stack">${notice('success', 'Provider access verified', 'Eligible tasks in this scope can reuse the connection.')}
    ${section('Connection details', `<div class="panel panel-pad">${facts([
      ['Integration', `<code>${escapeText(release.name)}@${escapeText(release.version)}</code>`], ['Provider resource', escapeText(connection.label)],
      ['Installation', escapeText(contexts[route.context].name)], ['Credential custody', 'Installation Vault'],
    ])}</div>`)}<div>${link('detail', 'Manage integration', { id, kind: 'secondary' })}</div></div>`;
}

function domains(release, id) {
  const integration = getActivation(id);
  const connection = getConnection(id);
  const verified = !!connection?.domain && integration?.enabled;
  const covered = integration?.target === 'Starter Web' || integration?.target === 'Entire workspace';
  const ready = integration?.enabled && covered;
  const navigationId = id || 'cloudflare';
  const useAction = !ready ? link('detail', 'View DNS integration', { id: navigationId, kind: 'primary' }) :
    verified ? link('detail', 'Manage integration', { id, kind: 'secondary' }) :
      connection ? link('domain-review', 'Review DNS change', { id, kind: 'primary' }) :
        link('connect', `Connect ${release.title}`, { id, kind: 'primary' });
  return `<nav class="crumb eyeline" aria-label="App breadcrumb">Product Engineering / Starter Web / Domains</nav>` +
    header('Starter Web', 'Manage public domains and verify DNS and HTTPS.', '', '<span class="pill">Production</span>') +
    `<nav class="tabs" aria-label="App section">${link('domains', 'Domains', { id, current: true })}${link('connections', 'Connections')}${link('installed', 'Integrations')}</nav>
    <div class="split"><div class="stack">
      ${verified ? notice('success', 'Domain is ready', 'The provider record was observed and HTTPS was verified for starter.example.net.') :
        !ready ? notice('attention', 'DNS integration needed for Starter Web', 'Enable a DNS integration for Starter Web or the entire workspace to continue.') :
          connection ? notice('success', 'Connection verified', `${connection.label} is ready to use for this domain.`) :
            notice('attention', 'Connect a DNS zone', 'The app can use the enabled integration after you authorize a zone that covers the domain.')}
      ${section('Custom domains', `<div class="panel divided"><div class="record"><div><h3>starter.example.net</h3><p>Web service · Production</p></div>
        ${verified ? status('Healthy', 'success', 'check') : status('Setup needed', 'attention')}</div>
        ${verified ? '<div class="record"><div><h3>DNS record</h3><p><code>CNAME starter → starter-web.edge.example.net</code></p></div>' + status('Verified', 'success', 'check') + '</div>' +
          '<div class="record"><div><h3>HTTPS certificate</h3><p>Observed at the public address</p></div>' + status('Verified', 'success', 'check') + '</div>' : ''}
        </div>`)}
      <div class="actions">${useAction}</div>
    </div><aside class="panel panel-pad"><h2>Integration in use</h2>${facts([
      ['Package', `<code>${escapeText(release.name)}@${escapeText(release.version)}</code>`],
      ['Activation', ready ? escapeText(integration.target) : 'Unavailable for this app'],
      ['Connection', connection ? escapeText(connection.label) : 'Awaiting authorization'],
    ])}</aside></div>`;
}

function domainReview(release, id) {
  const activation = getActivation(id);
  const connection = getConnection(id);
  if (!activation?.enabled || !connection || !['Starter Web', 'Entire workspace'].includes(activation.target)) return domains(release, id);
  return header('Review DNS change', 'Starter Web · Production · starter.example.net') +
    `<div class="split"><form class="stack" data-form="apply-domain">
      ${section('Proposed record', `<div class="panel panel-pad">${facts([
        ['Type', '<code>CNAME</code>'], ['Name', '<code>starter.example.net</code>'],
        ['Target', '<code>starter-web.edge.example.net</code>'],
      ])}</div>`)}
      ${notice('info', 'Verification follows the provider change', 'Platfolio checks the DNS result and the HTTPS endpoint before it marks the domain ready.')}
      <div class="actions form-actions"><button class="button primary" type="submit">Apply DNS record</button>${link('domains', 'Cancel', { id, kind: 'secondary' })}</div>
    </form><aside class="panel panel-pad"><h2>Provider connection</h2>${facts([
      ['Integration', `<code>${escapeText(release.name)}@${escapeText(release.version)}</code>`],
      ['Authorized zone', escapeText(connection.label)], ['App scope', 'Starter Web · Production'],
    ])}</aside></div>`;
}
