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
        ${link(connection ? 'connected' : 'connect', connection ? 'View connection' : 'Connect ' + release.title, { id, kind: 'secondary' })}</div></div>`;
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

function publishing() {
  const submissions = Object.values(state.submissions);
  return header('Publishing', 'Submit exact npm releases for hub review and track their status.',
    link('submit', 'Submit integration', { kind: 'primary', glyph: 'publish' })) +
    section('Integration submissions', `<div class="panel divided">${submissions.length ? submissions.map(submission => 
      `<div class="record"><div><h3>${link('submitted', submission.name, { id: submission.id })}</h3>
      <p><code>${escapeText(submission.version)}</code> · ${escapeText(submission.publisher)}</p></div>
      <div class="record-evidence">${submissionBadge(submission)}${link('submitted', 'View submission', { id: submission.id, kind: 'secondary' })}</div></div>`).join('') :
      '<div class="panel-pad"><p>No integration submissions yet.</p></div>'}</div>`);
}

function submissionBadge(submission) {
  return {
    pending: status('In review', 'info'), changes: status('Changes requested', 'attention'), approved: status('Published', 'success', 'check'),
  }[submission.status];
}

function submit() {
  const draft = state.draft ?? { name: '@northline/dns', version: '1.0.0', source: 'https://code.example.net/northline/dns', notes: 'Adds per-zone DNS record management for private workspaces.' };
  const checked = draft.validation;
  return `<nav class="crumb eyeline" aria-label="Publishing breadcrumb">${link('publishing', 'Publishing')} / Integrations</nav>` +
    header('Submit an integration', 'Send an npm release to the Platfolio hub for catalog review.') +
    `<div class="split"><form class="stack fields" data-form="submission">
      <div class="panel panel-pad fields">
        <label class="field">npm package<input name="package" value="${escapeText(draft.name)}" required spellcheck="false"></label>
        <label class="field">Exact version<input name="version" value="${escapeText(draft.version)}" required spellcheck="false"></label>
        <label class="field">Source repository<input name="source" type="url" value="${escapeText(draft.source)}" required></label>
        <div class="field"><label for="release-notes">Release notes</label><textarea id="release-notes" name="notes" required>${escapeText(draft.notes)}</textarea></div>
        <label class="field"><span id="publisher-proof-label">Publisher proof</span><select name="ownership" aria-labelledby="publisher-proof-label" aria-describedby="publisher-proof-help">
          <option value="provenance"${draft.ownership !== 'manual' ? ' selected' : ''}>Verify npm provenance against this source</option>
          <option value="manual"${draft.ownership === 'manual' ? ' selected' : ''}>Request manual publisher verification</option>
        </select><small id="publisher-proof-help">Manual verification is available for releases without provenance.</small></label>
      </div>
      ${draft.error ? notice('attention', draft.error.title, draft.error.body) : ''}
      ${checked ? notice('success', draft.ownership === 'manual' ? 'Package validated' : 'Package and publisher verified',
        draft.ownership === 'manual' ? 'The reviewer will confirm publisher control before approval.' :
        'Integrity, integration manifest, SDK compatibility and publisher control were verified for this release.') : ''}
      ${checked ? `<div class="panel panel-pad">${facts([['Requested capabilities', 'Manage DNS records in a selected zone'],
        ['Review destination', draft.name.startsWith('@platfolio/') ? 'Official listing · Uses the declared installation targets' : 'Community listing · Spokes only'],
        ['Release digest', `<code>${releaseDigest(draft)}</code>`]])}</div>` : ''}
      <div class="actions form-actions">
        <button class="button ${checked ? 'secondary' : 'primary'}" type="submit" value="validate">Validate release</button>
        ${checked ? '<button class="button primary" type="submit" value="submit">Submit for review</button>' : ''}
        ${link('publishing', 'Cancel', { kind: 'secondary' })}
      </div>
    </form><aside class="stack">
      <section class="panel panel-pad section"><h2>Before you submit</h2><p>Publish the exact version to npm. Include a Platfolio manifest that declares capabilities, required permissions and SDK compatibility.</p></section>
      <section class="panel panel-pad section"><h2>Where it can run</h2><p>Approved community packages can appear in the catalog for spokes. Only approved @platfolio releases can be enabled on hub teams.</p></section>
    </aside></div>`;
}

function submitted(submission) {
  if (!submission) return publishing();
  const metadata = releases[submission.releaseId] ?? Object.values(releases).find(release => release.name === submission.name);
  const mode = metadata?.hub ? 'Hub and private workspaces' : 'Private workspaces';
  const outcomes = {
    pending: notice('info', 'Submitted for hub review', 'A reviewer will check the source, package evidence and requested permissions.'),
    changes: notice('attention', 'Changes requested', submission.reason),
    approved: notice('success', 'Published in the marketplace', `This exact release is available for ${mode.toLowerCase()}.`),
  };
  return header(submission.name, `Integration submission · v${submission.version}`, link('publishing', 'Back to publishing', { kind: 'secondary' }), submissionBadge(submission)) +
    `<div class="split"><div class="stack">${outcomes[submission.status]}
      ${section('Review activity', `<div class="panel divided">
        <div class="record"><div><h3>Release submitted</h3><p>Exact artifact and publisher evidence recorded</p></div>${status('Received', 'success', 'check')}</div>
        ${submission.status !== 'pending' ? `<div class="record"><div><h3>${submission.status === 'approved' ? 'Catalog release published' : 'Reviewer requested changes'}</h3><p>${submission.status === 'approved' ? 'Reviewed digest and eligibility attached to the listing' : escapeText(submission.reason)}</p></div>${submissionBadge(submission)}</div>` : ''}
      </div>`)}
      <div class="actions">${submission.status === 'approved' ? link('detail', 'View marketplace listing', { id: submission.releaseId, context: 'spoke', kind: 'primary' }) : ''}
      ${submission.status === 'changes' ? button('revise', 'Revise submission', 'primary', submission.id) : ''}</div>
    </div><aside class="panel panel-pad"><h2>Submitted release</h2>${facts([
      ['Exact version', `<code>${escapeText(submission.version)}</code>`],
      ['Bundle digest', `<code>${releaseDigest(submission)}</code>`],
      ['Publisher', escapeText(submission.publisher)], ['Eligible installation types', mode],
    ])}</aside></div>`;
}

function queue() {
  const submissions = Object.values(state.submissions);
  return header('Integration reviews', 'Review npm artifacts before admitting a release to the marketplace.') +
    section('Review queue', `<div class="panel divided">${submissions.map(submission =>
      `<div class="record"><div><h3>${link('review', submission.name, { id: submission.id })}</h3>
      <p><code>${escapeText(submission.version)}</code> · ${escapeText(submission.publisher)}</p></div>
      <div class="record-evidence">${submissionBadge(submission)}${link('review', 'Open review', { id: submission.id, kind: 'secondary' })}</div></div>`).join('') ||
      '<div class="panel-pad"><p>There are no submissions to review.</p></div>'}</div>`);
}

function review(submission) {
  if (!submission) return queue();
  const official = submission.name.startsWith('@platfolio/');
  const verdict = official ? 'Official catalog placement' : 'Private workspaces only';
  return `<nav class="crumb eyeline" aria-label="Review breadcrumb">${link('queue', 'Integration reviews')} / ${escapeText(submission.name)}</nav>` +
    header('Review integration release', `${submission.name}@${submission.version}`, '', submissionBadge(submission)) +
    `<div class="split"><div class="stack">
      ${section('Validation evidence', `<div class="panel divided">${[
        ['Publisher control', submission.ownership === 'manual' ? 'Reviewer must confirm control of the npm package' : 'npm provenance matches the submitted source'],
        ['Package integrity', 'Submitted version matches the pinned bundle digest'],
        ['Platfolio SDK', 'Manifest and compatible adapter entry point verified'],
        ['Requested permissions', 'DNS record management for a selected zone'],
      ].map(([label, description]) => `<div class="record"><div><h3>${label}</h3><p>${description}</p></div>
        ${label === 'Publisher control' && submission.ownership === 'manual' && submission.status !== 'approved' ?
          status('Review needed','attention') : status('Verified','success','check')}</div>`).join('')}</div>`)}
      ${section('Source and release notes', `<div class="panel panel-pad">${facts([
        ['Source repository', `<code>${escapeText(submission.source)}</code>`], ['Release notes', escapeText(submission.notes)],
      ])}</div>`)}
      ${notice(official ? 'info' : 'attention', verdict, official ?
        'Approval publishes the release. Activation requires a supported installation and declared capability.' :
        'Approval publishes a community listing. The hub package policy blocks activation on hub teams.')}
      ${submission.status === 'pending' ? `<form class="stack" data-form="review">
        <label class="field">Reviewer note<textarea name="reason" placeholder="Required when requesting changes"></textarea></label>
        ${route.event === 'review-note' ? notice('attention', 'Add a reviewer note', 'Explain what the publisher should change before resubmitting.') : ''}
        ${route.event === 'publisher-proof' ? notice('attention', 'Confirm publisher control before publishing', 'Verify the npm publisher through the submitted source and record the result.') : ''}
        ${submission.ownership === 'manual' ? '<label class="confirm"><input type="checkbox" name="publisherConfirmed"><span>I verified that this publisher controls the npm package.</span></label>' : ''}
        <div class="actions form-actions"><button class="button primary" type="submit" value="approve">Approve and publish</button>
        <button class="button" type="submit" value="changes">Request changes</button></div></form>` :
        notice(submission.status === 'approved' ? 'success' : 'attention', submission.status === 'approved' ? 'Review complete' : 'Returned to publisher',
          submission.status === 'approved' ? 'The exact approved release is discoverable in the marketplace.' : submission.reason)}
    </div><aside class="panel panel-pad"><h2>Review target</h2>${facts([
      ['Publisher', escapeText(submission.publisher)], ['Artifact digest', `<code>${releaseDigest(submission)}</code>`],
      ['Catalog eligibility', verdict], ['Execution', official ? 'Trusted installation runtime' : 'Isolated integration runner'],
    ])}</aside></div>`;
}
