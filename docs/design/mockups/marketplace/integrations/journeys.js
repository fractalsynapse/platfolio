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

function integrationJourney() {
  const journey = integrationJourneys[route.id];
  if (!journey || journey.context !== contexts[route.context].kind) return journeyDirectory();
  const release = releases[journey.provider];
  const event = ['review', 'verified'].includes(route.event) ? route.event : 'setup';
  const verified = event === 'verified';
  const reviewing = event === 'review';
  const [title, body] = verified ? journey.done : reviewing ? journey.review : journey.blocker;
  const action = verified ? journeyLink(route.id, 'setup', 'View setup', 'secondary') :
    reviewing ? journeyLink(route.id, 'verified', journey.apply) : journeyLink(route.id, 'review', journey.connect);
  return `<nav class="crumb eyeline" aria-label="Task location">${link('journeys', 'Integration journeys')} / ${escapeText(release.title)}</nav>` +
    header(journey.label, journey.location) +
    `<div class="split"><div class="stack">
      ${notice(verified ? 'success' : reviewing ? 'info' : 'attention', title, body)}
      ${verified ? section('Verification evidence', `<div class="panel panel-pad">${facts(journey.evidence.map(([label, value]) => [label, escapeText(value)]))}</div>`) : ''}
      <div class="actions">${action}
        ${route.id === 'cloudflare-dns' && event === 'setup' ? link('workspace-domains', 'Enter DNS records manually', { id: 'app', kind: 'secondary' }) : ''}
        ${verified && route.id === 'railway-launch' ? link('connections', 'Open private workspace', { context: 'spoke', kind: 'primary' }) : ''}
        ${verified && route.id === 'server-deploy' ? link('journey', 'Open rollback', { id: 'server-hosting', kind: 'primary' }) : ''}
      </div>
    </div><aside class="panel panel-pad"><h2>${verified ? 'Applied scope' : 'Task scope'}</h2>
      ${facts([...journey.target, ['Integration', release.name + '@' + release.version]].map(([label, value]) => [label, escapeText(value)]))}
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
      <div>${app ? link('journey', 'Manage with Cloudflare', { id: 'cloudflare-dns', kind: 'secondary' })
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
