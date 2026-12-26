function refinementLink(view, event, label, kind = 'primary') {
  return link(view, label, { event, kind });
}

const dnsMethods = {
  manual: 'Manual DNS',
  cloudflare: 'Cloudflare',
  northline: 'Northline DNS',
};

function dnsPlanRows() {
  const records = [
    ['CNAME', 'starter.example.net', 'starter-web.edge.example.net', 'Routing'],
    ['TXT', '_railway-verify.starter.example.net', 'railway-verify=example', 'Ownership'],
  ];
  return section('Records supplied by Railway', `<div class="panel divided">${records.map(([type, name, value, purpose]) =>
    `<div class="record"><div><h3>${type} · ${purpose}</h3><p><code>${name}</code></p><p><code>${value}</code></p></div></div>`).join('')}</div>`);
}

function dnsProviderJourney() {
  const event = route.event ?? 'choose';
  const demo = {
    review: ['manual', 'cloudflare'],
    switch: ['cloudflare', 'northline'],
    manual: ['cloudflare', 'manual'],
    delegated: ['cloudflare', 'northline'],
    verified: ['cloudflare', 'northline'],
  }[event] ?? ['manual', 'cloudflare'];
  const current = event === 'switch' ? state.domainProvider ?? demo[0] : state.dnsReview?.current ?? state.domainProvider ?? demo[0];
  const candidate = event === 'switch' ? demo[1] : state.dnsReview?.candidate ?? demo[1];
  const target = 'Starter Web · Staging · starter.example.net';
  const finish = event === 'verified';
  const delegated = event === 'delegated';
  const choosing = ['choose', 'switch'].includes(event);
  let content;
  if (choosing) {
    const label = current === 'manual' ? 'Choose a DNS method' : 'Change DNS provider';
    content = header(label, target) +
      `<form class="stack" data-form="dns-provider">
        <input type="hidden" name="current" value="${current}">
        ${section('Current DNS management', `<div class="panel panel-pad"><strong>${dnsMethods[current]}</strong><p>The existing hostname remains in service while you review a change.</p></div>`)}
        ${section('DNS provider', `<div class="panel panel-pad fields">
          <label class="field">Provider for starter.example.net<select name="candidate">
            ${Object.entries(dnsMethods).map(([id, title]) => `<option value="${id}"${id === candidate ? ' selected' : ''}>${title}${id === 'manual' ? ' · Copy the records yourself' : ' · example.net'}</option>`).join('')}
          </select></label><p>Railway supplies the required records. A connected DNS provider provisions them in its authorized zone.</p>
        </div>`)}
        <div class="actions"><button class="button primary" type="submit">Review DNS method</button></div>
      </form>`;
  } else if (event === 'needs-zone') {
    content = header('Authorize the DNS zone', target) +
      notice('attention', 'No verified matching zone', 'Connect a DNS grant for example.net. The hostname and Railway records stay in this review.') +
      `<div class="actions detail-tools">${refinementLink('dns-provider', 'review', 'Review authorized zone')}</div>`;
  } else if (event === 'check' || delegated || finish) {
    content = header(finish ? 'DNS provider verified' : 'Verify DNS provider change', target) +
      `<div class="stack">${finish ?
        notice('success', 'DNS, HTTPS, and endpoint verified', 'The selected DNS method is now active for this hostname.') :
        delegated ? notice('attention', 'DNS delegation still uses the previous provider', 'The new zone contains the records. Check nameservers at the registrar. The previous selection remains active until verification passes.') :
          notice('info', 'Checking DNS and HTTPS', 'Platfolio is verifying the zone, public DNS, certificate, and app endpoint for this hostname.')}
        ${section('Verification', `<div class="panel panel-pad">${facts([
          ['Verified provider', finish ? dnsMethods[state.domainProvider ?? candidate] : dnsMethods[current]],
          ['Candidate', dnsMethods[candidate]], ['Published records', finish || delegated ? 'Read back from candidate zone' : 'Checking'],
          ['Public DNS authority', finish ? 'Verified' : delegated ? 'Waiting for delegation' : 'Checking'],
          ['HTTPS and app endpoint', finish ? 'Verified' : 'Waiting for public DNS'],
        ])}</div>`)}
        <div class="actions">${finish ? refinementLink('dns-provider', 'switch', 'Change DNS provider', 'secondary') :
          `<form data-form="dns-verify"><input type="hidden" name="candidate" value="${candidate}"><button class="button primary" type="submit">Check DNS and HTTPS</button></form>`}</div>
      </div>`;
  } else {
    const manual = candidate === 'manual';
    content = header(manual ? 'Review manual DNS' : 'Review managed DNS', target) +
      `<div class="stack">${notice('info', manual ? 'Copy the existing Railway record set' : 'Platfolio will provision the Railway records',
        manual ? 'Keep the records in your DNS provider and verify public DNS and HTTPS. Existing records stay in place during the handoff.' :
          'The selected DNS integration will add or reconcile these records in the verified zone. Existing access stays in place while the candidate is checked.')}
        ${section('DNS method', `<div class="panel panel-pad">${facts([
          ['Current', dnsMethods[current]], ['Proposed', dnsMethods[candidate]], ['Destination', manual ? 'DNS provider you manage' : 'Authorized zone · example.net'],
        ])}</div>`)}
        ${dnsPlanRows()}
        <div class="actions">
          <form data-form="dns-apply"><input type="hidden" name="current" value="${current}"><input type="hidden" name="candidate" value="${candidate}">
          <button class="button primary" type="submit">${manual ? 'Verify my DNS records' : 'Provision and verify'}</button></form>
          ${refinementLink('dns-provider', 'choose', 'Back', 'secondary')}
        </div>
      </div>`;
  }
  return `<nav class="crumb eyeline" aria-label="Domain location">${link('journey', 'Starter Web Domains', { id: 'cloudflare-dns' })} / DNS provider</nav>${content}`;
}

function githubSso() {
  const ready = route.event === 'verified';
  const context = contexts[route.context];
  const issuer = route.context === 'spoke' ? 'auth.studio.example.net' : 'auth.platfolio.example.net';
  return header('GitHub sign-in', `${context.name} · Installation administration`) +
    `<div class="split"><div class="stack">
      ${ready ? notice('success', 'Test sign-in verified', 'GitHub is available on this installation’s sign-in page.') :
        notice('attention', 'Verify the integration before offering sign-in', 'Register the callback in your GitHub OAuth app, save the client secret in Vault, and use a test account to verify the round trip.')}
      ${section('GitHub OAuth application', `<div class="panel panel-pad">${facts([
        ['Keycloak callback', `<code>https://${issuer}/realms/platfolio/broker/github/endpoint</code>`],
        ['Client credential', ready ? 'Vault reference verified' : 'Save the GitHub OAuth client secret in this installation’s Vault'],
        ['Account access', 'Use the existing account linking and team membership policy'],
      ])}</div>`)}
      <div class="actions">${ready ? link('github-login', 'Open sign-in preview', { kind: 'primary' }) :
        refinementLink('github-sso', 'verified', 'Verify GitHub sign-in')}</div>
    </div><aside class="panel panel-pad"><h2>Scope</h2><p>GitHub sign-in is configured on this installation’s identity broker. GitHub App repository grants and hosted-app sign-in have their own setup.</p></aside></div>`;
}

function githubLogin() {
  const error = route.event === 'return-failed';
  const completed = route.event === 'signed-in';
  const workspace = route.context === 'spoke';
  return `<div class="auth-mockup"><header><a href="${path('catalog')}" aria-label="Platfolio"><span class="platfolio-wordmark"></span></a>
    <div class="actions">${button('theme', 'Change theme', 'secondary')}${link('catalog', 'Back to Platfolio', { glyph: 'back' })}</div></header>
    <main id="main" tabindex="-1" class="panel auth-mockup-card">
      <div><span class="auth-installation">${workspace ? 'Studio Sandbox · Private workspace' : 'Platfolio Hub'}</span>
      <h1>${completed ? 'Signed in with GitHub' : 'Sign in to Platfolio'}</h1>
      ${completed ? '' : `<p>Use your ${workspace ? 'private workspace' : 'hub'} account to continue.</p>`}</div>
      ${completed ? notice('success', 'Account verified', 'Continue to the workspace you originally requested.') +
        `<div class="actions">${link('catalog', 'Continue to workspace', { kind: 'primary' })}</div>` : `
      ${error ? notice('attention', 'GitHub sign-in could not finish', 'Try GitHub again or use your local Platfolio account.') : ''}
      <a class="button secondary signin-provider" href="${path('github-login')}?event=signed-in">${providerArtwork('github')}<span>Continue with GitHub</span></a>
      <div class="auth-divider">or sign in with your Platfolio account</div>
      <form class="stack" data-form="login-demo">
        <label class="field">Username or email<input name="username" placeholder="you@example.com" autocomplete="off"></label>
        <label class="field">Password<input type="password" name="password" autocomplete="off"></label>
        <div class="auth-inline"><label class="confirm"><input type="checkbox" checked><span>Keep me signed in</span></label><span class="muted">Forgot password?</span></div>
        <button class="button primary" type="submit">Sign in ${icon('arrow')}</button>
      </form>
      ${workspace ? '' : '<div class="auth-inline auth-create"><span>New to Platfolio?</span><span>Create an account</span></div>'}
      <div class="auth-return"><small>Returning to</small><strong>${workspace ? 'Starter Web / Staging' : 'Marketplace / Integrations'}</strong></div>`}
    </main><footer>Platfolio · Design preview</footer></div>`;
}

const initialServerKey = { label: 'Starter Worker · Staging', scope: 'Starter Worker · Staging', fingerprint: 'SHA256:example-preview-key', ready: true };

function serverKeys() {
  const event = route.event ?? 'list';
  const key = state.serverKey ?? initialServerKey;
  const typing = ['create', 'import', 'rotate'].includes(event);
  const createTitle = { create: 'Create SSH key', import: 'Import a private key', rotate: 'Rotate SSH key' }[event];
  let body;
  if (typing) {
    body = header(createTitle, 'Starter Worker · Staging · Server') +
      `<form class="stack" data-form="server-key">
        <input type="hidden" name="action" value="${event}">
        ${event === 'rotate' ? notice('info', 'Keep the current key active', 'Install and verify the replacement on the host before retiring its predecessor.') : ''}
        ${section('Key details', `<div class="panel panel-pad fields">
          <label class="field">Key label<input name="keyLabel" required value="${event === 'rotate' ? 'Starter Worker staging replacement' : ''}" placeholder="Starter Worker staging"></label>
          ${event === 'import' ? '<label class="field">Private key<textarea name="keyInput" placeholder="Mockup only. Do not enter a real private key."></textarea></label>' :
            '<p>Type <strong>Ed25519</strong></p>'}
          <p>The spoke stores the private key in its Vault. You can copy the public key and fingerprint.</p>
        </div>`)}
        <div class="actions"><button class="button primary" type="submit">${event === 'import' ? 'Save to Vault' : 'Generate key in Vault'}</button>${refinementLink('server-keys', 'list', 'Cancel', 'secondary')}</div>
      </form>`;
  } else if (event === 'install') {
    body = header('Authorize the public key on the host', 'Starter Worker · Staging · Server') +
      `<div class="stack">${notice('info', 'Host authorization required', 'Add this public key to the dedicated Server deployment account. Then verify the host key fingerprint and test the connection.')}
      ${section('Public key details', `<div class="panel panel-pad">${facts([
        ['Key label', escapeText(key.label)], ['Public key', '<code>ssh-ed25519 … starter-worker-staging</code>'],
        ['Credential fingerprint', `<code>${escapeText(key.fingerprint)}</code>`],
        ['Host fingerprint', 'Verify independently against the host administrator’s record'],
      ])}</div>`)}
      <div class="actions">${button('copy-demo-key', 'Copy public key', 'secondary')}<span id="key-copy-result" role="status"></span>
      <form data-form="server-key"><input type="hidden" name="action" value="verify"><button class="button primary" type="submit">Verify host access</button></form>
        ${refinementLink('server-keys', 'list', 'Back to SSH keys', 'secondary')}</div></div>`;
  } else if (event === 'retire') {
    const ready = key.ready && key.replacement;
    body = header('Review SSH key retirement', 'Starter Worker · Staging · Server') +
      `<form class="stack" data-form="server-key"><input type="hidden" name="action" value="retire">
        ${notice(ready ? 'attention' : 'info', ready ? 'Replacement verified' : 'Verify a replacement before retirement',
          ready ? 'Remove the old public key from the host after switching consumers. Verify the replacement still connects and the old key no longer opens a session.' :
            'Rotate the key and verify access before retiring this credential.') }
        <label class="confirm"><input type="checkbox" required${ready ? '' : ' disabled'}><span>I removed the previous key’s host authorization.</span></label>
        <div class="actions"><button class="button danger" type="submit"${ready ? '' : ' disabled'}>Retire old key</button>
        ${refinementLink('server-keys', ready ? 'ready' : 'rotate', ready ? 'Cancel' : 'Review rotation', 'secondary')}</div>
      </form>`;
  } else {
    body = header('Server SSH keys', 'Manage the credentials this private workspace uses to reach its Server hosts.',
      refinementLink('server-keys', 'create', 'Create SSH key')) +
      `<div class="stack">${event === 'ready' ? notice('success', 'Host access verified', 'This key is available to the reviewed Server placement.') : ''}
      ${event === 'retired' ? notice('success', 'Old key retired', 'The replacement stays active and the earlier fingerprint remains in the audit history.') : ''}
      ${section('SSH credentials', `<div class="panel panel-pad stack">${facts([
        ['Key', escapeText(key.label)], ['Fingerprint', `<code>${escapeText(key.fingerprint)}</code>`], ['Scope', escapeText(key.scope)],
        ['State', key.ready ? 'Verified for the selected host' : 'Public key installation needed'], ['Storage', 'Private key held in this spoke’s Vault'],
      ])}
      <div class="actions">${refinementLink('server-keys', key.ready ? 'rotate' : 'install', key.ready ? 'Rotate key' : 'Install public key', 'secondary')}
        ${refinementLink('server-keys', 'import', 'Import private key', 'secondary')}
        ${key.replacement ? refinementLink('server-keys', 'retire', 'Retire previous key', 'secondary') : ''}</div></div>`)}
      <div>${link('journey', 'Return to Server deployment', { id: 'server-deploy', kind: 'secondary' })}</div></div>`;
  }
  return `<nav class="crumb eyeline" aria-label="Server settings">${link('connections', 'Connections')} / Server / SSH keys</nav>${body}`;
}

function railwayTokenJourney() {
  const current = route.event ?? 'token';
  const workspace = 'Internal Platfolio';
  const fromApp = current.endsWith('-from-app');
  const stage = current.replace(/-from-app$/, '');
  const replacing = ['replace', 'wrong-workspace', 'replacement-wrong-type', 'confirm-replacement'].includes(stage);
  const verified = ['connected', 'replaced'].includes(stage);
  const confirming = ['confirm', 'confirm-replacement'].includes(stage);
  const submit = (label, value, kind = 'primary') =>
    `<button type="submit" class="button ${kind}" value="${value}">${label}</button>`;
  const input = `<div class="panel panel-pad fields">
    <label class="field"><span>Railway workspace token</span>
      <input type="password" name="token" autocomplete="off" autocapitalize="off" spellcheck="false" required aria-describedby="token-help">
    </label>
    <p id="token-help">In <a href="https://railway.com/account/tokens" target="_blank" rel="noopener noreferrer">Railway token settings</a>, select the workspace when you create the token.</p>
  </div>`;
  const scope = section('Verified workspace', `<div class="panel panel-pad">${facts([
    ['Railway workspace', workspace],
    ['Token access', 'All resources in this Railway workspace'],
    ['Credential storage', 'This private workspace’s Vault'],
  ])}</div>`);
  const heading = verified ? 'Railway connection' : replacing ? 'Replace Railway token' : 'Connect Railway';
  const subtitle = verified ? 'Hosting access for eligible apps in this private workspace.' :
    replacing ? `Use a new workspace token for ${workspace}.` : 'Use a workspace token to authorize Railway hosting.';
  let body;

  if (verified) {
    body = notice('success', stage === 'replaced' ? 'Railway token replaced' : 'Railway connected',
      `${workspace} is verified and the workspace token is saved in Vault.`) + scope +
      `<div class="actions">${fromApp ? link('journey', 'Continue Starter Web setup', {
        id: 'railway-hosting', event: 'review', kind: 'primary',
      }) : ''}${refinementLink('railway-token', 'replace', 'Replace token', fromApp ? 'secondary' : 'primary')}</div>`;
  } else if (confirming) {
    body = `<form class="stack" data-form="railway-token">${scope}<div class="actions">
      ${submit(replacing ? 'Save replacement token' : `Connect ${workspace}`, 'confirm')}
      ${submit('Cancel', 'cancel', 'secondary')}</div></form>`;
  } else {
    const blocker = stage === 'wrong-workspace' ?
      notice('attention', 'This token is for another workspace', `Use a workspace token for ${workspace}. The current token is still active.`) :
      stage.endsWith('wrong-type') ? notice('attention', 'Use a Railway workspace token',
        'In Railway, create a token with a workspace selected. An account or project token cannot connect this workspace.') : '';
    body = `<form class="stack" data-form="railway-token">${blocker}${section('Workspace token', input)}
      <div class="actions">${submit('Check token', 'check')}
      ${replacing ? refinementLink('railway-token', 'connected', 'Cancel', 'secondary') :
        fromApp ? link('journey', 'Back to hosting setup', { id: 'railway-hosting', kind: 'secondary' }) :
          link('connections', 'Cancel', { kind: 'secondary' })}</div></form>`;
  }

  return `<nav class="crumb eyeline" aria-label="Connection location">${link('connections', 'Connections')} / Railway</nav>
    ${header(heading, subtitle)}<div class="stack">${body}</div>`;
}
