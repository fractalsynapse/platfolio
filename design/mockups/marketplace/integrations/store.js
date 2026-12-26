function packageVersions(release) {
  return Object.entries(releases).filter(([id, entry]) =>
    entry.name === release.name && !state.withdrawn[id] && (!entry.local || contexts[route.context].kind === 'spoke'));
}

function recordedPin(release) {
  const entries = Object.entries(state.activations[route.context] ?? {}).filter(([id]) => releases[id]?.name === release.name);
  for (const target of new Set([currentTarget(), 'Entire workspace'])) {
    const match = entries.find(([, scopes]) => scopes[target] && !scopes[target].superseded);
    if (match) return { id: match[0], activation: match[1][target], release: releases[match[0]] };
  }
}

function versionLabel(release) {
  return `${release.name}@${release.version}`;
}

function versionRows(release, pin) {
  return `<div class="panel divided">${packageVersions(release).map(([id, option]) => {
    const current = pin?.id === id;
    return `<div class="record"><div><h3>Version ${escapeText(option.version)}</h3>
      <p>${option.local ? 'Validated by this workspace' : 'Reviewed release'}</p></div>
      <div class="record-evidence">${current ? status('Current pin', 'success', 'check') : ''}
        ${link('detail', 'Release details', { id, kind: 'secondary' })}</div></div>`;
  }).join('')}</div>`;
}

function manageRelease(release) {
  const pin = recordedPin(release);
  if (!pin) return detail(release, route.id);
  const { id, activation } = pin;
  const target = currentTarget();
  const inherited = target !== activation.target;
  const connection = getConnection(id);
  const blocked = contexts[route.context].kind === 'hub' && state.withdrawn[id];
  const next = packageVersions(release).find(([candidate]) => candidate !== id && catalogVisible(candidate, releases[candidate]) &&
    (!blocked || candidate !== activation.previousId));
  const previous = activation.previousId && !state.withdrawn[activation.previousId] && releases[activation.previousId];
  const outcome = {
    enabled: notice('success', 'Integration enabled', 'Continue to the task to verify or authorize its provider resource.'),
    updated: notice('success', 'Update verified', 'The new pin is active for this scope. Work already started can finish on its earlier pin.'),
    restored: notice('success', 'Previous pin restored', 'New work uses the reviewed earlier release.'),
    disabled: notice('info', 'Integration disabled', 'New work is blocked in this scope. Provider grants and release history are retained.'),
    disconnected: notice('info', 'Connection disconnected', 'The package pin remains available. Connect a verified resource before using the affected capability.'),
  };
  return `<nav class="crumb eyeline" aria-label="Marketplace breadcrumb">${link('installed', 'Installed')} / ${escapeText(release.title)}</nav>` +
    header(`Manage ${release.title}`, `${contexts[route.context].team} · ${target}`, '', activation.enabled ?
      blocked ? status('Approval withdrawn', 'attention') : status(inherited ? 'Workspace default' : 'Enabled', 'success', 'check') : status('Disabled')) +
    `<div class="split"><div class="stack">${blocked ? notice('attention', 'This release cannot start new hub work', 'Choose an eligible reviewed version. This pin remains in the activation history.') : outcome[route.event] ?? ''}
      ${section('Active configuration', `<div class="panel panel-pad stack">${facts([
        ['Release pin', `<code>${escapeText(versionLabel(pin.release))}</code>`],
        ['Scope', escapeText(inherited ? `Inherited from ${activation.target}` : activation.target)],
        ['Connection', escapeText(connection?.label ?? 'Connect from the task that needs access')],
      ])}<div class="actions">
      ${blocked ? '' : activation.enabled ? link('detail', 'Open tasks', { id, kind: 'primary' }) : link('enable', 'Review re-enable', { id, kind: 'primary' })}
      ${activation.enabled ? link('disable', inherited ? 'Disable for this app' : 'Review disable', { id, kind: 'secondary' }) : ''}
      ${connection ? link('disconnect', 'Review disconnection', { id, kind: 'secondary' }) : ''}</div></div>`)}
      ${section('Reviewed versions', versionRows(release, pin))}
    </div><aside class="stack">
      ${next && activation.enabled ? section('Available update', `<div class="panel panel-pad stack"><p>Version ${escapeText(next[1].version)} is available. This scope keeps its current pin until you approve the update.</p><div>${link('switch', 'Review update', { id: next[0], kind: 'secondary' })}</div></div>`) : ''}
      ${previous && activation.enabled && next?.[0] !== activation.previousId ? section('Previous pin', `<div class="panel panel-pad stack"><p>${escapeText(versionLabel(previous))}</p><div>${link('switch', 'Review rollback', { id: activation.previousId, event: 'rollback', kind: 'secondary' })}</div></div>`) : ''}
    </aside></div>`;
}

function switchRelease(candidate, candidateId) {
  const pin = recordedPin(candidate);
  if (!pin?.activation.enabled || pin.id === candidateId || !canEnable(candidate)) return manageRelease(candidate);
  const rollback = route.event === 'rollback' && pin.activation.previousId === candidateId;
  const target = currentTarget();
  const action = rollback ? 'Restore previous pin' : 'Apply update';
  const blocked = route.event === 'readiness-failed';
  return header(rollback ? `Roll back ${candidate.title}` : `Update ${candidate.title}`, `${contexts[route.context].team} · ${target}`) +
    `<div class="split"><form class="stack" data-form="switch-version">
      ${section('Compare release pins', `<div class="panel panel-pad">${facts([
        ['Current', `<code>${escapeText(versionLabel(pin.release))}</code>`],
        ['Proposed', `<code>${escapeText(versionLabel(candidate))}</code>`],
        ['Scope', escapeText(target)],
      ])}</div>`)}
      ${blocked ? notice('attention', 'Candidate readiness check failed', 'The current release remains active. Recheck the installation worker before preparing a fresh update review.') : ''}
      ${notice('info', 'Connections remain scoped', 'The candidate must be compatible with this installation. The running pin remains active until readiness is verified.')}
      ${section('Requested capabilities', capabilityRows(candidate, contexts[route.context].kind))}
      <div class="actions"><button class="button primary" type="submit"${blocked ? ' disabled' : ''}>${action}</button>${link('manage', 'Cancel', { id: pin.id, kind: 'secondary' })}</div>
    </form><aside class="panel panel-pad"><h2>Release evidence</h2>${facts([
      ['Review', 'Exact published release'], ['Bundle digest', `<code>${escapeText(releaseDigest(candidate))}</code>`],
    ])}</aside></div>`;
}

function disconnectRelease(release, id) {
  const connection = getConnection(id);
  if (!connection) return manageRelease(release);
  return header(`Disconnect ${release.title}`, currentTarget()) +
    `<form class="stack" data-form="disconnect-provider">
      ${notice('attention', 'Provider access ends for new calls', 'The installed version and deployment records remain. Tasks using this resource will need another authorized connection.')}
      ${section('Connection', `<div class="panel panel-pad">${facts([
        ['Authorized target', escapeText(connection.label)], ['Package pin', escapeText(versionLabel(release))],
      ])}</div>`)}
      <label class="confirm"><input type="checkbox" required><span>I reviewed the affected resource and tasks.</span></label>
      <div class="actions"><button class="button danger" type="submit">Disconnect provider</button>${link('manage', 'Cancel', { id, kind: 'secondary' })}</div>
    </form>`;
}
