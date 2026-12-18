const runnerHost = 'studio-node-01';
const runnerHub = 'https://hub.example.invalid';
const runnerFingerprint = 'SHA256:4Q8jbG2kWMKzN8oDxkF3ijTz22nY14covXXDp18m2W7';
const runnerInstall = 'curl -fsS ' + runnerHub + '/install/server-runner.sh -o install-server-runner.sh && sudo sh install-server-runner.sh';
const runnerInstallWget = 'wget -qO install-server-runner.sh ' + runnerHub + '/install/server-runner.sh && sudo sh install-server-runner.sh';

function runnerLink(label, event = '', kind = 'secondary') {
  return link('server-runners', label, { event, kind });
}

function runnerControl(intent, label, kind = 'primary') {
  return `<button type="submit" name="intent" value="${intent}" class="button ${kind}">${escapeText(label)}</button>`;
}

function runnerForm(content) {
  return `<form class="stack" data-form="server-runner">${content}</form>`;
}

function runnerCommand(command) {
  return `<code class="runner-command">${escapeText(command)}</code>`;
}

function runnerBreadcrumb(label) {
  return `<nav class="crumb" aria-label="Server runner breadcrumb">${link('connections', 'Connections')} <span aria-hidden="true">/</span>
    ${label ? runnerLink('Server runners', '', '') + ' <span aria-hidden="true">/</span> ' + escapeText(label) : 'Server runners'}</nav>`;
}

function runnerRecord(title, detail, badge = '', actions = '') {
  return `<div class="record"><div><h3>${escapeText(title)}</h3><p>${escapeText(detail)}</p></div>
    <div class="record-evidence">${badge}${actions}</div></div>`;
}

function runnerInventory(runner) {
  const registered = ['checking', 'ready', 'offline', 'revoked'].includes(runner.status);
  const indicator = {
    ready: status('Ready', 'success', 'check'),
    checking: status('Checking host', 'info'),
    offline: status('Offline', 'attention'),
    revoked: status('Revoked', 'danger'),
  }[runner.status];
  const inventory = registered ? runnerRecord(runnerHost, runner.workspace ? runner.workspace + ' · Debian 13' : 'Debian 13 · x86_64 · No workspaces', indicator,
    runnerLink('View server', 'host')) : '<div class="panel-pad"><p>Approve a runner to add its server to inventory. Launch lists hosts after their checks pass.</p></div>';
  const requests = runner.status === 'pending' ? runnerRecord(runnerHost, 'Debian 13 · x86_64 · Fingerprint ' + runnerFingerprint,
    status('Pending approval', 'info'), runnerLink('Review request', 'review', 'primary')) :
    runner.status === 'rejected' ? runnerRecord(runnerHost, 'Registration ended. A new request requires a new setup code.', status('Rejected', 'danger')) :
    '<div class="panel-pad"><p>No pending requests.</p></div>';
  return header('Server runners', 'Register and review the private Linux servers that can host this team’s workspaces.',
    runnerLink('Add server runner', 'install', 'primary')) +
    `<div class="stack">${section('Server inventory', `<div class="panel divided">${inventory}</div>`)}
      ${section('Registration requests', `<div class="panel divided">${requests}</div>`)}
      <div>${runnerLink('Launch private workspace', 'launch')}</div></div>`;
}

function runnerInstallPage(runner) {
  const expired = route.event === 'expired';
  const unavailable = expired || runner.codeUsed;
  const code = runner.code === 2 ? 'EXAMPLE-7M4D' : 'EXAMPLE-3K9P';
  return header('Install a server runner', 'Run the installer on the Linux server that will host the workspace.') +
    `<div class="split"><div class="stack">
      ${expired ? notice('attention', 'Setup code expired', 'Reset the code and enter the replacement when the installer prompts for registration.') : ''}
      ${runner.codeUsed && !expired ? notice('info', 'Setup code already used', 'Reset the code to start another registration. Review the original request in Server runners.') : ''}
      ${route.event === 'reset' ? notice('success', 'Setup code replaced', 'Any unused previous code has expired. Existing runner approvals are still valid.') : ''}
      ${section('Download and run', `<div class="panel panel-pad stack">
        <p>The installer detects Debian or RHEL, verifies the matching release, and sets up the systemd service.</p>
        ${runnerCommand(runnerInstall)}
        <div>${button('runner-copy', 'Copy install command')}</div>
        <details><summary>Use wget</summary>${runnerCommand(runnerInstallWget)}</details>
        <p id="runner-copy-result" aria-live="polite"></p>
      </div>`)}
      ${section('Register with this team', `<div class="panel panel-pad stack">
        <p>Enter the team setup code at the installer prompt. Then return here to review the request.</p>
        ${unavailable ? '' : runnerCommand(code)}
        ${runnerForm(`<div class="actions">${unavailable ? '' : runnerControl('register', 'Simulate registration')}
          ${runnerControl('reset-code', 'Reset setup code', 'secondary')}</div>`)}
      </div>`)}
    </div><aside class="panel panel-pad"><h2>Enrollment</h2>${facts([
      ['Team', escapeText(contexts[route.context].team)], ['Hub', `<code>${runnerHub}</code>`],
      ['Setup code', expired ? 'Expired' : runner.codeUsed ? 'Used' : 'One use · expires in 15 minutes'], ['Supported launch targets', 'Debian 12 and 13 · RHEL 9 and 10'],
      ['Network', 'Outbound HTTPS to hub and registry'],
    ])}</aside></div>`;
}

function runnerReviewPage(runner) {
  if (runner.status !== 'pending') return runnerInventory(runner);
  return header('Review runner registration', 'Match the identity fingerprint shown on the server before deciding.', '', status('Pending approval', 'info')) +
    `<div class="split"><div class="stack">
      ${section('Server checks', `<div class="panel panel-pad">${facts([
        ['Hostname', runnerHost], ['Operating system', 'Debian 13 · x86_64'], ['Runner version', '0.1.0'],
        ['Runner identity fingerprint', `<code>${runnerFingerprint}</code>`],
        ['Installer and service', 'Signed release verified · systemd active'], ['Preflight', 'Docker Compose, disk and hub connection passed'],
      ])}</div>`)}
      ${runnerForm(`<div class="panel panel-pad fields">
        <label class="field" for="runner-fingerprint">Fingerprint from server terminal</label>
        <input id="runner-fingerprint" name="fingerprint" placeholder="${runnerFingerprint}" spellcheck="false" autocomplete="off">
        ${route.event === 'fingerprint' ? notice('danger', 'Fingerprint did not match', 'Check the server terminal and enter the fingerprint again.') : ''}
        <div>${runnerControl('approve', 'Approve runner')}</div></div>`)}
      ${runnerLink('Reject this request', 'reject', 'danger-outline')}
    </div><aside class="panel panel-pad"><h2>Approval scope</h2>${facts([
      ['Team', escapeText(contexts[route.context].team)], ['Destination', runnerHost],
      ['Access', 'Reviewed install, update and rollback jobs for this team'],
    ])}</aside></div>`;
}

function runnerHostPage(runner) {
  if (!['checking', 'ready', 'offline', 'revoked'].includes(runner.status)) return runnerInventory(runner);
  const ready = runner.status === 'ready';
  const stateLabel = { checking: 'Waiting for the first verified heartbeat', ready: 'Ready for deployment', offline: 'Runner unreachable', revoked: 'Runner revoked' }[runner.status];
  const description = {
    checking: 'The team approved this runner. It becomes selectable after the authenticated service checks in and host preflight passes.',
    ready: 'The service is connected and host preflight passed.',
    offline: 'Check the systemd service and outbound HTTPS from the host.',
    revoked: 'Enroll and approve a replacement to resume hosted operations.',
  }[runner.status];
  return header(runnerHost, 'Server inventory · ' + contexts[route.context].team, runnerLink('Back to inventory')) +
    `<div class="readable stack">
      ${notice(ready ? 'success' : runner.status === 'checking' ? 'info' : 'attention', stateLabel, description)}
      ${section('Host details', `<div class="panel panel-pad">${facts([
        ['Operating system', 'Debian 13 · x86_64'], ['Identity', `<code>${runnerFingerprint}</code>`],
        ['Last verified heartbeat', ready ? 'Just now' : runner.status === 'checking' ? 'Pending' : '12 minutes ago'],
        ['Workspace', escapeText(runner.workspace ?? 'None')],
      ])}</div>`)}
      <div class="actions">${ready ? runnerLink(runner.workspace ? 'Manage private workspace' : 'Launch private workspace', runner.workspace ? 'verified' : 'launch', 'primary') : ''}
        ${runner.status !== 'revoked' ? runnerLink('Revoke runner', 'revoke', 'danger-outline') : runnerLink('Add replacement runner', 'install', 'primary')}</div>
      ${runner.status === 'revoked' ? '' : runnerForm(runner.status === 'ready'
        ? runnerControl('lose-heartbeat', 'Simulate lost heartbeat', 'secondary') : runnerControl('heartbeat', 'Simulate verified heartbeat', 'secondary'))}
    </div>`;
}

function runnerLaunchPage(runner) {
  const ready = runner.status === 'ready' && !runner.workspace;
  return header('Launch a private workspace', 'Choose the hosting provider and review a destination for Studio Lab.') +
    `<div class="readable stack">
      <nav class="tabs" aria-label="Hosting provider">${link('journey', 'Railway', { id: 'railway-launch' })}${link('server-runners', 'Server', { event: 'launch', current: true })}</nav>
      ${ready ? section('Server destination', `<div class="panel panel-pad fields">
        <label class="field">Destination<select><option>${runnerHost} · Ready</option></select></label>
        <small>Only approved hosts with a current heartbeat and passing preflight appear here.</small>
      </div>`) : notice('attention', 'No eligible Server destination', 'Approve a runner and verify it is online with a passing host preflight.')}
      <div>${ready ? runnerLink('Review launch', 'launch-review', 'primary') : runnerLink('Open server runners', '', 'primary')}</div>
    </div>`;
}

function runnerDeploymentPage(runner) {
  const launched = route.event === 'verified';
  if (launched ? !runner.workspace : runner.status !== 'ready' || runner.workspace) return runnerLaunchPage(runner);
  return header(launched ? runner.workspace : 'Review private workspace launch', 'Server · ' + runnerHost,
    '', launched ? status('Deployment verified', 'success', 'check') : '') +
    `<div class="readable stack">
      ${launched ? notice('success', 'Workspace is ready for first sign-in', 'The runner verified site, API and identity from the private network. Open the site from the LAN or VPN.') :
        notice('info', 'Review the exact installer and host', 'Approving this plan sends an install job to this runner.') }
      ${section(launched ? 'Verification' : 'Launch plan', `<div class="panel panel-pad">${facts([
        ['Workspace', 'Studio Lab'], ['Destination', runnerHost], ['Installer', 'Platfolio 0.14.0 · signed release and locked profile'],
        ['Site', '<code>https://studio-lab.example.invalid</code>'],
        [launched ? 'Site, API and identity' : 'Effects', launched ? 'Verified from the server network' : 'Create workspace services and persistent volumes'],
      ])}</div>`)}
      ${launched ? `<div class="actions">${runnerLink('Review workspace update', 'update', 'primary')}${runnerLink('View server', 'host')}</div>` :
        runnerForm(`<div class="actions">${runnerControl('launch', 'Launch workspace')}${runnerLink('Change destination', 'launch')}</div>`)}
    </div>`;
}

function runnerUpdatePage(runner) {
  if (!runner.workspace) return runnerLaunchPage(runner);
  const updated = runner.pin === '0.14.1';
  return header('Manage Studio Lab', 'Server · ' + runnerHost) +
    `<div class="readable stack">
      ${runner.status === 'ready' ? notice('info', updated ? 'Review rollback to 0.14.0' : 'Review update to 0.14.1',
        'Compare the exact pins and verify the recovery point before applying.') : notice('attention', 'Runner unavailable', 'Bring the enrolled runner online before scheduling any change.')}
      ${section('Workspace release', `<div class="panel panel-pad">${facts([
        ['Current verified pin', updated ? '0.14.1' : '0.14.0'], ['Candidate', updated ? '0.14.0' : '0.14.1'],
        ['Recovery point', 'Verified · Same host and volumes'],
      ])}</div>`)}
      ${runner.status === 'ready' ? runnerForm(runnerControl('update', updated ? 'Apply rollback' : 'Apply update')) : ''}
      ${runnerLink('Back to workspace', 'verified', '')}
    </div>`;
}

function serverRunners() {
  const runner = state.runners[route.context] ?? {};
  const event = route.event ?? '';
  const pages = {
    install: runnerInstallPage, expired: runnerInstallPage, reset: runnerInstallPage, review: runnerReviewPage, fingerprint: runnerReviewPage,
    host: runnerHostPage, launch: runnerLaunchPage, 'launch-review': runnerDeploymentPage, verified: runnerDeploymentPage,
    update: runnerUpdatePage,
    reject: current => current.status === 'pending' ? runnerDecision('Reject this registration?', 'This request will close. The operator can start again with a new code.', 'reject', 'Reject runner', 'review') : runnerInventory(current),
    revoke: current => ['checking', 'ready', 'offline'].includes(current.status) ? runnerDecision('Revoke this runner?', 'New jobs will stop. Running workspaces and their volumes stay on the server.', 'revoke', 'Revoke runner', 'host') : runnerInventory(current),
  };
  return runnerBreadcrumb(event ? 'Server setup' : '') + (Object.hasOwn(pages, event) ? pages[event](runner) : runnerInventory(runner));
}

function runnerDecision(title, description, intent, label, back) {
  return header(title, runnerHost + ' · ' + contexts[route.context].team) +
    `<div class="readable stack">${notice('attention', 'Review the effect', description)}
      ${runnerForm(`${intent === 'reject' ? '<label class="field">Reason for rejection<input name="reason" required></label>' : ''}
        <div class="actions">${runnerLink('Cancel', back)}${runnerControl(intent, label, 'danger')}</div>`)}</div>`;
}

function updateServerRunner(intent, form) {
  if (contexts[route.context].kind !== 'hub' || route.view !== 'server-runners') return;
  const runner = state.runners[route.context] ??= {};
  const move = event => go('server-runners', '', route.context, event);
  if (intent === 'reset-code') {
    runner.code = runner.code === 2 ? 1 : 2;
    runner.codeUsed = false;
    move('reset');
  } else if (intent === 'register' && !runner.codeUsed && [undefined, 'rejected', 'revoked'].includes(runner.status) && route.event !== 'expired') {
    runner.codeUsed = true;
    runner.status = 'pending';
    move();
  } else if (intent === 'approve' && runner.status === 'pending') {
    if (form.get('fingerprint')?.trim() !== runnerFingerprint) return move('fingerprint');
    runner.status = 'checking';
    move('host');
  } else if (intent === 'heartbeat' && ['checking', 'offline'].includes(runner.status)) {
    runner.status = 'ready';
    move('host');
  } else if (intent === 'lose-heartbeat' && runner.status === 'ready') {
    runner.status = 'offline';
    move('host');
  } else if (intent === 'reject' && runner.status === 'pending' && route.event === 'reject' && form.get('reason')?.trim()) {
    runner.status = 'rejected';
    move();
  } else if (intent === 'revoke' && ['checking', 'ready', 'offline'].includes(runner.status) && route.event === 'revoke') {
    runner.status = 'revoked';
    move('host');
  } else if (intent === 'launch' && runner.status === 'ready' && !runner.workspace && route.event === 'launch-review') {
    runner.workspace = 'Studio Lab';
    runner.pin = '0.14.0';
    move('verified');
  } else if (intent === 'update' && runner.status === 'ready' && runner.workspace && route.event === 'update') {
    runner.pin = runner.pin === '0.14.0' ? '0.14.1' : '0.14.0';
    move('update');
  }
}
