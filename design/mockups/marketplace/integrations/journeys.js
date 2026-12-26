const integrationJourneys = {
  'railway-launch': {
    context: 'hub', provider: 'railway', label: 'Launch a private workspace',
    location: 'Fractal Synapse · Launch private workspace',
    target: [['Railway workspace', 'Internal Platfolio'], ['Private workspace', 'Studio Sandbox'], ['Installer', 'Reviewed Platfolio release']],
    blocker: ['Railway authorization needed', 'The selected workspace needs a current hub launch grant. Reconnect to resume this launch.'],
    connect: 'Connect Railway',
    review: ['Review private workspace launch', 'Confirm the hosting workspace and installer before creating services. The private workspace owns its app grants.'],
    apply: 'Launch workspace',
    done: ['Private workspace verified', 'The reviewed installer is running. Open the workspace to set up local app access.'],
    evidence: [['Site and API', 'Ready'], ['Installer and hosting project', 'Matched'], ['Private workspace', 'Open workspace']],
  },
  'railway-hosting': {
    context: 'spoke', provider: 'railway', label: 'Deploy to Railway',
    location: 'Starter Web · Staging · Configuration',
    target: [['Hosting', 'Railway'], ['Project and environment', 'Starter Web · Staging'], ['Public service', 'web']],
    blocker: ['Authorize the staging project', 'Choose one Railway project. Reuse the verified project grant for future deployments here.'],
    connect: 'Connect Railway project',
    review: ['Review Railway deployment', 'The project grant is verified and saved in Vault. Review the pinned container and selected environment.'],
    apply: 'Deploy Starter Web',
    done: ['Starter Web deployed', 'Railway and the spoke observed the reviewed workload in staging.'],
    evidence: [['Running image', 'Matches reviewed digest'], ['Service health', 'Healthy'], ['Railway HTTPS address', 'Verified']],
  },
  'railway-recovery': {
    context: 'spoke', provider: 'railway', label: 'Back up and restore a volume',
    location: 'Starter Worker · Staging · Lifecycle',
    target: [['Provider', 'Railway'], ['Volume', 'job-state'], ['Destination', 'Starter Worker · Staging']],
    blocker: ['A verified recovery point is required', 'Select an eligible backup for this volume or create a backup before reviewing a restore.'],
    connect: 'Choose recovery point',
    review: ['Review volume restore', 'Check the selected checkpoint, target volume and impact on the staging worker before approval.'],
    apply: 'Restore reviewed checkpoint',
    done: ['Restore verified', 'The spoke checked the restored volume and the worker independently.'],
    evidence: [['Recovery point', 'Selected checkpoint restored'], ['Volume mount', '/var/lib/starter-worker'], ['Worker readiness', 'Healthy']],
  },
  'github-source': {
    context: 'spoke', provider: 'github', label: 'Import, build, and pull from GHCR',
    location: 'Starter Web · Add app · Import Docker Compose',
    target: [['Repository', 'fractalsynapse/platfolio-starter-web'], ['Compose file', 'compose.yaml'], ['Image registry', 'GHCR']],
    blocker: ['Allow this repository in GitHub', 'Select the repository on the GitHub App installation. This import will pick up where you left off.'],
    connect: 'Connect GitHub',
    review: ['Review the selected source and build', 'Check the resolved commit and managed Actions workflow. The GHCR pull is scoped to the selected image package.'],
    apply: 'Run reviewed build',
    done: ['Build and image verified', 'Deploy from the observed digest after reviewing the deployment.'],
    evidence: [['Repository and Compose', 'Matched to the selected commit'], ['Actions workload OIDC', 'Repository, workflow and run verified'], ['GHCR image', 'Scoped pull verified by digest']],
  },
  'github-identity': {
    context: 'spoke', provider: 'github', label: 'Set up GitHub sign-in',
    location: 'Shared Identity · Production · Configuration',
    target: [['Identity provider', 'GitHub'], ['Identity broker', 'Shared Identity'], ['Consumer', 'Starter Web']],
    blocker: ['GitHub sign-in needs approval', 'Authorize this app’s callback and identity scope through the workspace identity broker.'],
    connect: 'Review GitHub OAuth setup',
    review: ['Review GitHub sign-in', 'Confirm the consuming app, callback and identity permission before testing sign-in.'],
    apply: 'Verify browser sign-in',
    done: ['GitHub sign-in verified', 'A browser round trip reached the selected app through the identity broker.'],
    evidence: [['Consuming application', 'Starter Web'], ['OAuth callback', 'Matched the reviewed callback'], ['User session', 'Verified']],
  },
  'cloudflare-dns': {
    context: 'spoke', provider: 'cloudflare', label: 'Manage DNS for an app',
    location: 'Starter Web · Staging · Domains',
    target: [['Hostname', 'starter.example.net'], ['Service', 'web'], ['DNS mode', 'Manage with Cloudflare']],
    blocker: ['Authorize a zone for this hostname', 'Use the zone containing starter.example.net. You can also enter the DNS records manually.'],
    connect: 'Authorize Cloudflare zone',
    review: ['Review DNS changes', 'Check the authorized zone and routing and ownership records before applying them.'],
    apply: 'Apply reviewed domain changes',
    done: ['Custom hostname is ready', 'The custom address is ready after the three checks complete.'],
    evidence: [['Cloudflare DNS', 'Routing and ownership records verified'], ['HTTPS', 'Certificate verified'], ['Application endpoint', 'Healthy']],
  },
  'cloudflare-r2': {
    context: 'spoke', provider: 'cloudflare', label: 'Attach an R2 bucket',
    location: 'Starter Web · Staging · Configuration',
    target: [['Container', 'web'], ['Existing R2 bucket', 'starter-web-staging'], ['Grant scope', 'Read and write to this bucket']],
    blocker: ['R2 bucket grant needed', 'Authorize the selected bucket for this container. Platfolio stores the credentials in this workspace’s Vault.'],
    connect: 'Authorize R2 bucket',
    review: ['Review the bucket attachment', 'Review the five R2 inputs and selected bucket before deploying or redeploying the container.'],
    apply: 'Attach and verify bucket',
    done: ['R2 attachment verified', 'The application wrote and read a temporary object with its binding and removed it after verification.'],
    evidence: [['Provider access', 'Exact bucket verified'], ['Container inputs', '5 Vault-backed bindings'], ['App read/write', 'Verified']],
  },
  'codex-worker': {
    context: 'spoke', provider: 'codex', label: 'Run a support task with Codex',
    location: 'Platfolio · Support · Support agent',
    target: [['Runtime', 'Codex App Server'], ['Project', 'Platfolio'], ['Tools', 'Read feedback and draft a response']],
    blocker: ['Worker sign-in required', 'Connect the worker account before running this support task.'],
    connect: 'Authorize Codex worker',
    review: ['Review permitted worker tools', 'Review the selected project and allowed tools. A write tool that needs approval pauses at the exact request.'],
    apply: 'Start support run',
    done: ['Support run complete', 'Read the result and any approval request in this task. A draft remains available for review.'],
    evidence: [['Worker account and runtime', 'Verified'], ['Progress', 'Run and tool events recorded'], ['Result', 'Draft ready for review']],
  },
  'server-deploy': {
    context: 'spoke', provider: 'server', label: 'Deploy to a Server host',
    location: 'Starter Worker · Staging · Configuration',
    target: [['Provider', 'Server'], ['SSH placement', 'Starter Worker · Staging'], ['Volume', 'job-state']],
    blocker: ['Verify the host and Compose placement', 'Confirm the host key, choose key or password authentication, and verify registry access from the host.'],
    connect: 'Set up Server access',
    review: ['Review Server deployment', 'The host key and project match the Vault grant. Review the exact image digest and named volume before you deploy.'],
    apply: 'Deploy Starter Worker',
    done: ['Server deployment verified', 'The runner observed the pinned image and a healthy worker on the approved host.'],
    evidence: [['SSH host key and placement', 'Verified'], ['Image and named volume', 'Match reviewed settings'], ['Private worker', 'Healthy']],
  },
  'server-hosting': {
    context: 'spoke', provider: 'server', label: 'Roll back a Server deployment',
    location: 'Starter Worker · Staging · Configuration',
    target: [['Provider', 'Server'], ['SSH placement', 'Starter Worker · Staging'], ['Volume', 'job-state']],
    blocker: ['Choose a verified image and checkpoint', 'Select a verified deployment from this environment. A stateful workload also needs compatible recovery evidence.'],
    connect: 'Select previous deployment',
    review: ['Review image rollback', 'Compare the current and previous verified image pins. Check placement and retained volume compatibility before approval.'],
    apply: 'Apply reviewed rollback',
    done: ['Previous image verified', 'The Server runner observed the earlier digest and a healthy private worker after rollback.'],
    evidence: [['SSH host key and placement', 'Verified'], ['Running image', 'Matches the previous verified pin'], ['Named volume and worker', 'Original volume mounted · Healthy']],
  },
};

function journeyDirectory() {
  const context = contexts[route.context].kind;
  const rows = Object.entries(integrationJourneys).filter(([, journey]) => journey.context === context);
  return header('Integration journeys', 'Open a task to see where setup starts and what success looks like.') +
    section('Tasks', `<div class="panel divided">${rows.map(([id, journey]) =>
      `<div class="record"><div class="record-description">${logo(releases[journey.provider])}<div>
        <h3>${link('journey', journey.label, { id })}</h3><p>${escapeText(journey.location)}</p></div></div>
        ${link('journey', 'Open task', { id, kind: 'secondary' })}</div>`).join('')}</div>`) +
    `<p class="detail-tools">${link('journeys', context === 'hub' ? 'View private workspace tasks' : 'View hub tasks', {
      context: context === 'hub' ? 'spoke' : 'hub',
    })}</p>`;
}

function journeyLink(id, event, label, kind = 'primary') {
  return `<a class="button ${kind}" href="${path('journey', id)}?event=${event}">${escapeText(label)}</a>`;
}

function journeyScope(id) {
  if (route.context !== 'spoke') return contexts[route.context].team;
  if (id.startsWith('server-') || ['railway-backup', 'railway-recovery'].includes(id)) return 'Starter Worker';
  if (id.startsWith('codex-')) return 'Entire workspace';
  return 'Starter Web';
}

function journeyAccess(journey, id) {
  const resource = {
    'railway-launch': 'Internal Platfolio · Railway workspace',
    'railway-update': 'Studio Sandbox · Original Railway project',
    'railway-hosting': 'Starter Web · Railway staging project',
    'railway-backup': 'Starter Worker · job-state volume',
    'railway-recovery': 'Starter Worker · Verified job-state checkpoint',
    'github-identity': 'Starter Web · GitHub OAuth callback',
    'github-registry': 'GHCR · Starter Web image package',
    'cloudflare-dns': 'Cloudflare · example.net zone',
    'cloudflare-r2': 'R2 · starter-web-staging bucket',
    'codex-worker': 'Platfolio · Support worker account',
    'server-deploy': 'Starter Worker · Approved SSH host and Compose project',
    'server-hosting': 'Starter Worker · Earlier pin and recovery evidence',
  }[id] ?? journey.target[0][1];
  const method = id === 'server-deploy' ? '<label class="field">SSH authentication<select name="method"><option>SSH key</option><option>Password</option></select></label>' :
    id === 'railway-hosting' ? '<label class="field">Railway authorization<select name="method"><option>Project-scoped OAuth</option><option>Workspace token</option></select></label>' : '';
  return `<form class="stack" data-form="journey-access">
    ${section('Verify the selected resource', `<div class="panel panel-pad fields">
      <label class="field">Access to use<select name="resource"><option value="expected">${escapeText(resource)} · Requested scope</option><option value="other">Choose a different resource</option></select></label>
      ${method}
      ${id === 'server-deploy' ? `<label class="field">SSH credential<select><option>Starter Worker · Staging</option></select></label>
        <div>${link('server-keys', 'Manage SSH keys', { kind: 'secondary' })}</div>` : ''}
      <p>Reuse verified access or continue through the provider setup for the displayed scope.</p>
    </div>`)}
    ${route.event === 'scope-mismatch' ? notice('attention', 'This access does not cover the selected task', 'Choose the original resource or return to setup to change the task scope.') : ''}
    <div class="actions"><button type="submit" class="button primary">Verify access and continue</button>
    ${id === 'railway-hosting' ? refinementLink('railway-token', 'token-from-app', 'Connect with workspace token', 'secondary') : ''}
    ${journeyLink(id, 'setup', 'Back to task', 'secondary')}</div>
  </form>`;
}

function integrationJourney() {
  const journey = integrationJourneys[route.id];
  if (!journey || journey.context !== contexts[route.context].kind) return journeyDirectory();
  const release = releases[journey.provider];
  const scope = journeyScope(route.id);
  const entries = Object.entries(state.activations[route.context] ?? {});
  const resolved = [scope, 'Entire workspace'].map(target =>
    entries.find(([id, scopes]) => releases[id]?.name === release.name && scopes[target] && !scopes[target].superseded)).find(Boolean);
  const pin = resolved && (resolved[1][scope] ?? resolved[1]['Entire workspace']);
  const withdrawn = route.context !== 'spoke' && resolved && state.withdrawn[resolved[0]];
  const event = route.event ?? 'setup';
  const verified = event === 'verified';
  const reviewing = event === 'review';
  const verifying = event === 'verifying';
  const failed = event === 'failed';
  const declined = event === 'declined';
  const accessing = ['authorize', 'scope-mismatch'].includes(event);
  const disabled = !pin?.enabled || withdrawn;
  const [title, body] = withdrawn ? ['Hub approval for the active release was withdrawn', 'Select a reviewed eligible version to resume this task.'] : disabled ? ['Enable the integration for this task', 'Review the exact release at this scope, then resume here.'] :
    verified ? journey.done : reviewing ? journey.review :
    verifying ? ['Verifying the provider result', 'Keep this task open or return from operation history. Platfolio checks the exact scope and result before reporting success.'] :
    declined ? ['Tool call declined', 'The requested action was skipped. The run and decision evidence stay available.'] :
    failed ? ['Provider verification needs attention', 'Check the selected resource and its access. Start a fresh review if the scope changed.'] : journey.blocker;
  const action = withdrawn ? link('manage', 'Manage active release', { id: resolved[0], kind: 'primary' }) : disabled ? button('journey-enable', `Review ${release.title} activation`, 'primary', route.id) :
    verified ? journeyLink(route.id, 'setup', 'View setup', 'secondary') :
    verifying ? journeyLink(route.id, 'verified', 'View verification') :
    declined ? link('journey', 'Return to support agent', { id: 'codex-worker', kind: 'secondary' }) :
    failed ? journeyLink(route.id, 'authorize', 'Review provider access') :
    reviewing && route.id === 'cloudflare-dns' ? refinementLink('dns-provider', 'review', 'Review provider and Railway records') :
    reviewing ? journeyLink(route.id, 'verifying', journey.apply) : journeyLink(route.id, 'authorize', journey.connect);
  return `<nav class="crumb eyeline" aria-label="Task location">${link('journeys', 'Integration journeys')} / ${escapeText(release.title)}</nav>` +
    header(journey.label, journey.location) +
    `<div class="split"><div class="stack">
      ${notice(!disabled && verified ? 'success' : !disabled && (reviewing || verifying) ? 'info' : 'attention', title, body)}
      ${!disabled && verified ? section('Verification evidence', `<div class="panel panel-pad">${facts(journey.evidence.map(([label, value]) => [label, escapeText(value)]))}</div>`) : ''}
      ${!disabled && accessing ? journeyAccess(journey, route.id) : `<div class="actions">${action}
        ${route.id === 'cloudflare-dns' && event === 'setup' ? link('dns-provider', 'Choose DNS provider', { kind: 'secondary' }) : ''}
        ${route.id === 'cloudflare-dns' && event === 'setup' ? link('workspace-domains', 'Enter DNS records manually', { id: 'app', kind: 'secondary' }) : ''}
        ${reviewing && route.id === 'codex-approval' ? journeyLink(route.id, 'declined', 'Decline tool call', 'secondary') : ''}
        ${verified && !disabled && route.id === 'railway-launch' ? link('connections', 'Open private workspace', { context: 'spoke', kind: 'primary' }) : ''}
        ${verified && !disabled && route.id === 'server-deploy' ? link('journey', 'Open rollback', { id: 'server-hosting', kind: 'primary' }) : ''}
      </div>`}
    </div><aside class="panel panel-pad"><h2>${verified ? 'Applied scope' : 'Task scope'}</h2>
      ${facts([...journey.target, ['Activation scope', scope], ['Integration', release.name]].map(([label, value]) => [label, escapeText(value)]))}
    </aside></div>`;
}

function workspaceDomainJourney() {
  const app = route.context === 'spoke';
  return header(app ? 'App domains' : 'Workspace domains',
    app ? 'Starter Web · Staging' : 'Studio Sandbox · Site, API, Identity, Registry') +
    `<div class="split"><div class="stack">
      ${section('Enter DNS records manually', `<div class="panel panel-pad">${facts([
        ['Type', 'CNAME'], ['Name', app ? 'starter.example.net' : 'workspace.example.net'],
        ['Value', 'Copy the reviewed provider target'],
      ])}</div>`)}
      ${notice('info', 'Verify after updating DNS', 'Platfolio checks routing, HTTPS and the selected endpoint separately.')}
    </div><aside class="stack">
      ${section('Domain scope', `<div class="panel panel-pad"><p>${app ? 'This hostname routes to the selected app service.' : 'These hostnames route to the private workspace services. Open the workspace to manage an app hostname.'}</p></div>`)}
      <div>${app ? link('dns-provider', 'Choose an automated provider', { kind: 'secondary' })
        : link('journey', 'Open app Domains', { id: 'cloudflare-dns', context: 'spoke', kind: 'secondary' })}</div>
    </aside></div>`;
}

function hubConnections() {
  const needsEnable = route.event === 'setup';
  const railwayStatus = needsEnable ? 'Integration not enabled' : 'No current launch grant';
  const railwayAction = needsEnable ? link('detail', 'Set up Railway', { id: 'railway', kind: 'primary' })
    : link('journey', 'Connect for a workspace task', { id: 'railway-launch', kind: 'primary' });
  return header('Connections', 'Review provider access for this hub team and open the private workspaces it manages.',
    link('catalog', 'Browse integrations', { kind: 'secondary' })) +
    `<div class="stack">
      ${section('Hub provider access', `<div class="panel divided"><div class="record">
        <div class="record-description">${logo(releases.railway)}<div><h3>Railway</h3><p>Internal Platfolio · Workspace management</p></div></div>
        <div class="record-evidence">${status(railwayStatus, 'attention')}
          ${railwayAction}</div>
      </div><div class="record">
        <div class="record-description">${logo(releases.server)}<div><h3>Server runners</h3><p>Private Linux hosts for this team's workspaces</p></div></div>
        ${link('server-runners', 'Manage server runners', { kind: 'secondary' })}
      </div></div>`)}
      ${section('Deployed private workspaces', `<div class="panel divided"><div class="record">
        <div><h3>Studio Sandbox</h3><p>Railway hosting · Last verified by the hub</p></div>
        <div class="record-evidence">${status('Deployed', 'success', 'check')}
          ${link('connections', 'Open private workspace', { context: 'spoke', kind: 'secondary' })}
          ${link('workspace-domains', 'Manage workspace domains')}</div>
      </div></div>`)}
      <p>Open a private workspace to manage its app connections and provider grants.</p>
    </div>`;
}

Object.assign(integrationJourneys, {
  'railway-update': {
    context: 'hub', provider: 'railway', label: 'Update a private workspace',
    location: 'Fractal Synapse · Studio Sandbox · Workspace update',
    target: [['Private workspace', 'Studio Sandbox'], ['Placement', 'Original Railway project'], ['Installer', 'Reviewed update release']],
    blocker: ['Renew access to this Railway workspace', 'Use the original Railway workspace grant to resume the saved update.'],
    connect: 'Reconnect Railway',
    review: ['Review the workspace update', 'Compare the current and proposed installer pins. Keep the project, volumes, and local Vault in place.'],
    apply: 'Apply reviewed update',
    done: ['Workspace update verified', 'The site and API report the selected installer identity and the local setup checks passed.'],
    evidence: [['Installer pin', 'Matches reviewed release'], ['Site and API', 'Ready'], ['Local Vault and identity', 'Verified']],
  },
  'railway-backup': {
    context: 'spoke', provider: 'railway', label: 'Create a Railway volume backup',
    location: 'Starter Worker · Staging · Lifecycle',
    target: [['Railway project', 'Starter Worker'], ['Environment', 'Staging'], ['Volume', 'job-state']],
    blocker: ['Verify access to the selected volume', 'Confirm the Railway connection can read and back up the mounted volume.'],
    connect: 'Check backup access',
    review: ['Review the volume backup', 'Record a recovery point for this mounted volume under the stated retention policy.'],
    apply: 'Create reviewed backup',
    done: ['Backup recorded and verified', 'The verification ties the checkpoint to the original volume. Restore is a separate reviewed operation.'],
    evidence: [['Volume and environment', 'Matched'], ['Recovery point', 'Retained'], ['Destination access', 'Verified']],
  },
  'github-build': {
    context: 'spoke', provider: 'github', label: 'Run GitHub Actions with workload identity',
    location: 'Starter Web · Staging · Deployments',
    target: [['Repository', 'fractalsynapse/platfolio-starter-web'], ['Workflow', 'Managed build'], ['Environment', 'Staging']],
    blocker: ['Authorize this workflow and repository', 'A verified GitHub App grant must cover the repository that owns the selected workflow.'],
    connect: 'Review GitHub workflow access',
    review: ['Review Actions dispatch', 'Confirm the workflow and source revision. Accept build evidence only from the matching GitHub Actions OIDC claims.'],
    apply: 'Dispatch reviewed build',
    done: ['Build evidence verified', 'The run matches the selected repository, workflow and source revision.'],
    evidence: [['Workflow run', 'Matched'], ['Workload OIDC', 'Issuer, repository and run verified'], ['Build output', 'Image digest recorded']],
  },
  'github-registry': {
    context: 'spoke', provider: 'github', label: 'Pull a pinned image from GHCR',
    location: 'Starter Web · Staging · Configuration',
    target: [['Registry', 'GitHub Container Registry'], ['Resource', 'Starter Web image package'], ['Pull target', 'Reviewed image digest']],
    blocker: ['GHCR pull access needed', 'Authorize read access to the image package used by this deployment.'],
    connect: 'Authorize GHCR pull',
    review: ['Review image access', 'Bind a scoped read grant to this exact repository and digest.'],
    apply: 'Verify the pinned pull',
    done: ['GHCR image verified', 'The spoke read the authorized image and verified the digest.'],
    evidence: [['Repository', 'Matched'], ['Image digest', 'Verified'], ['Grant', 'Read only']],
  },
  'codex-approval': {
    context: 'spoke', provider: 'codex', label: 'Review a Codex tool request',
    location: 'Platfolio · Support · Support agent',
    target: [['Support run', 'Feedback triage'], ['Proposed action', 'Save a support reply draft'], ['Project', 'Platfolio']],
    blocker: ['Codex is waiting for a decision', 'The tool is paused. Review the exact project and proposed action before authorizing it.'],
    connect: 'Review tool request',
    review: ['Approve a single tool call', 'Review the draft and the action that writes it to this support project. You can decline and keep the evidence.'],
    apply: 'Approve tool call',
    done: ['Tool call completed', 'The approved draft was recorded for the selected run. Sending the reply needs its own approval.'],
    evidence: [['Tool grant', 'Bound to this action'], ['Run state', 'Resumed'], ['Result', 'Draft saved']],
  },
});
