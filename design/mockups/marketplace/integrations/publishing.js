function publisherRecords(context = route.context) {
  return Object.values(state.submissions).filter(submission => submission.context === context);
}

function releaseMetadata(submission) {
  return releases[submission.releaseId] ?? Object.values(releases).find(release => release.name === submission.name) ?? releases.northline;
}

function publishing() {
  const submissions = publisherRecords();
  return header('Publishing', 'Submit an exact npm release and follow its catalog review.',
    link('submit', 'Submit integration', { kind: 'primary', glyph: 'publish' })) +
    section('Integration submissions', submissionRows(submissions)) +
    (submissions.length ? '' : notice('info', 'Start with a published npm version',
      'Bring the exact package name, source repository and a short description of the release. Platfolio checks the artifact before it can be listed.'));
}

function submissionRows(submissions, reviewer = false) {
  if (!submissions.length) return '<div class="panel panel-pad"><p>No submissions in this view.</p></div>';
  const view = reviewer ? 'review' : 'submitted';
  return `<div class="panel divided">${submissions.map(submission =>
    `<div class="record"><div><h3>${link(view, submission.name, { id: submission.id })}</h3>
    <p><code>${escapeText(submission.version)}</code> · ${escapeText(submission.publisher)}</p></div>
    <div class="record-evidence">${submissionBadge(submission)}${link(view, reviewer ? 'Open review' : 'View submission', { id: submission.id, kind: 'secondary' })}</div></div>`).join('')}</div>`;
}

function submissionBadge(submission) {
  return {
    pending: status('In review', 'info'), changes: status('Changes requested', 'attention'),
    approved: status('Published', 'success', 'check'), withdrawn: status('Withdrawn', 'attention'),
  }[submission.status];
}

function submit() {
  const draft = state.draft ?? { name: '', version: '', source: '', notes: '' };
  const checked = draft.validation;
  const official = draft.name.startsWith('@platfolio/');
  return `<nav class="crumb eyeline" aria-label="Publishing breadcrumb">${link('publishing', 'Publishing')} / Integrations</nav>` +
    header('Submit an integration', 'Send a public npm release to the Platfolio hub for catalog review.') +
    `<div class="split"><form class="stack fields" data-form="submission">
      ${draft.revisionOf ? notice('info', 'Changes requested on an earlier release', 'Review the note, then submit the next exact npm version. The earlier decision stays in your history.') : ''}
      <div class="panel panel-pad fields">
        <label class="field">npm package<input name="package" placeholder="@publisher/package" value="${escapeText(draft.name)}" required spellcheck="false"></label>
        <label class="field">Exact version<input name="version" placeholder="1.0.0" value="${escapeText(draft.version)}" required spellcheck="false"></label>
        <label class="field">Source repository<input name="source" type="url" value="${escapeText(draft.source)}" required></label>
        <label class="field">Release notes<textarea name="notes" required>${escapeText(draft.notes)}</textarea></label>
        <label class="field">Publisher proof<select name="ownership">
          <option value="provenance"${draft.ownership !== 'manual' ? ' selected' : ''}>Verify npm provenance</option>
          <option value="manual"${draft.ownership === 'manual' ? ' selected' : ''}>Verify control with a one-time npm tag</option>
        </select><small>Official @platfolio releases require a trusted Platfolio release attestation.</small></label>
      </div>
      ${draft.error ? notice('attention', draft.error.title, draft.error.body) : ''}
      ${checked ? `${notice('success', 'Artifact validated', 'The manifest, supported SDK and npm integrity passed. Publisher proof is checked during review.')}
        ${section('Validated release', `<div class="panel panel-pad">${facts([
          ['Package', escapeText(versionLabel(draft))],
          ['Review placement', official ? 'Official · Declared installation targets' : 'Community · Spokes only'],
          ['Requested capabilities', escapeText(releaseMetadata(draft).capabilities.map(([capability]) => capability).join(' · '))],
          ['Artifact digest', escapeText(releaseDigest(draft))],
        ])}</div>`)}` : ''}
      <div class="actions"><button class="button ${checked ? 'secondary' : 'primary'}" type="submit" value="validate">Validate release</button>
        ${checked ? '<button class="button primary" type="submit" value="submit">Submit for review</button>' : ''}
        ${link('publishing', 'Cancel', { kind: 'secondary' })}</div>
    </form><aside class="stack">
      ${section('Publish to npm first', '<div class="panel panel-pad"><p>Publish an exact version with your manifest, SDK range, entry point, declared capabilities and permissions. Submit the source for those exact bytes.</p></div>')}
      ${section('Marketplace placement', '<div class="panel panel-pad"><p>Reviewed community integrations can appear for private workspaces. A compatible package can also be added directly from npm on a spoke.</p></div>')}
    </aside></div>`;
}

function submitted(submission) {
  if (!submission || submission.context !== route.context) return publishing();
  const metadata = releaseMetadata(submission);
  const official = submission.name.startsWith('@platfolio/');
  const mode = official && metadata.hub ? 'Hub and private workspaces' : 'Private workspaces';
  const outcomes = {
    pending: notice('info', 'Submitted for hub review', 'The reviewer checks the exact artifact, source and publisher proof. You can return here to see the decision.'),
    changes: notice('attention', 'Changes requested', submission.reason),
    approved: notice('success', 'Published in the marketplace', `This exact release is listed for ${mode.toLowerCase()}.`),
    withdrawn: notice('attention', 'Release withdrawn', submission.reason),
  };
  return header(submission.name, `Integration submission · v${submission.version}`, link('publishing', 'Back to publishing', { kind: 'secondary' }), submissionBadge(submission)) +
    `<div class="split"><div class="stack">${outcomes[submission.status]}
      ${submission.ownership === 'manual' && submission.status === 'pending' ? publisherChallenge(submission) : ''}
      ${section('Review activity', `<div class="panel divided">
        <div class="record"><div><h3>Release submitted</h3><p>Exact version and artifact recorded</p></div>${status('Received', 'success', 'check')}</div>
        ${submission.status === 'pending' ? '' : `<div class="record"><div><h3>Reviewer decision</h3><p>${escapeText(submission.reason)}</p></div>${submissionBadge(submission)}</div>`}
      </div>`)}
      <div class="actions">${submission.status === 'approved' ? link('detail', 'View marketplace listing', { id: submission.releaseId, context: 'public', event: metadata.hub ? 'hub' : 'spoke', kind: 'primary' }) : ''}
      ${['changes', 'withdrawn'].includes(submission.status) ? button('revise', 'Prepare a new version', 'primary', submission.id) : ''}</div>
    </div><aside class="panel panel-pad"><h2>Submitted release</h2>${facts([
      ['Package', escapeText(versionLabel(submission))], ['Bundle digest', escapeText(releaseDigest(submission))],
      ['Publisher proof', submission.status === 'approved' || submission.status === 'withdrawn' ? 'Verified' : 'Review pending'],
      ['Eligible installation types', mode],
    ])}</aside></div>`;
}

function publisherChallenge(submission) {
  const tag = submission.challenge;
  return section('Verify npm package control', `<div class="panel panel-pad stack"><p>In npm, point this one-time dist-tag at the exact submitted version, then return to this submission.</p>
    ${facts([['Dist-tag', `<code>${escapeText(tag)}</code>`], ['Version it must point to', escapeText(versionLabel(submission))]])}
    ${submission.challengeReady ? notice('success', 'Challenge ready for review', 'The reviewer can verify the tag and exact artifact before publication.') :
      `<form data-form="publisher-proof"><button type="submit" class="button secondary">I placed the tag</button></form>`}
  </div>`);
}

function queue() {
  const all = Object.values(state.submissions);
  const history = route.event === 'history';
  const items = all.filter(submission => history ? submission.status !== 'pending' : submission.status === 'pending');
  const tab = (label, event, active) => `<a href="${path('queue')}${event ? '?event=' + event : ''}"${active ? ' aria-current="page"' : ''}>${label}</a>`;
  return header('Integration reviews', 'Review exact npm artifacts and publisher evidence before catalog publication.') +
    `<nav class="tabs" aria-label="Review queue section">${tab('Needs review', '', !history)}${tab('Decision history', 'history', history)}</nav>` +
    section(history ? 'Recorded decisions' : 'Pending submissions', submissionRows(items, true));
}

function review(submission) {
  if (!submission) return queue();
  const official = submission.name.startsWith('@platfolio/');
  const verdict = official ? 'Official catalog placement' : 'Community · Spokes only';
  const published = submission.status === 'approved';
  const pending = submission.status === 'pending';
  const metadata = releaseMetadata(submission);
  return `<nav class="crumb eyeline" aria-label="Review breadcrumb">${link('queue', 'Integration reviews')} / ${escapeText(submission.name)}</nav>` +
    header('Review integration release', versionLabel(submission), '', submissionBadge(submission)) +
    `<div class="split"><div class="stack">
      ${section('Release and publisher evidence', `<div class="panel panel-pad">${facts([
        ['Source', escapeText(submission.source)], ['Release notes', escapeText(submission.notes)],
        ['Package integrity', 'Exact npm version and bundle digest checked'], ['SDK', 'Supported adapter entry point'],
        ['Publisher proof', pending ? submission.ownership === 'manual' ?
          submission.challengeReady ? 'Exact npm tag ready for verification' : 'Awaiting the publisher’s npm tag' :
          official ? 'Trusted Platfolio release attestation required' : 'npm provenance to verify' : submission.verified ? 'Verified against the artifact' : 'Unverified'],
      ])}</div>`)}
      ${section('Declared capabilities and permissions', capabilityRows(metadata))}
      ${notice('info', verdict, 'The review controls catalog visibility. Owners still approve activation and grant access to their resources.')}
      ${pending || published ? reviewActions(submission) : notice('attention', submission.status === 'withdrawn' ? 'Release withdrawn' : 'Returned to publisher', submission.reason)}
    </div><aside class="panel panel-pad"><h2>Decision target</h2>${facts([
      ['Publisher', escapeText(submission.publisher)], ['Package', escapeText(versionLabel(submission))],
      ['Bundle digest', escapeText(releaseDigest(submission))], ['Catalog eligibility', verdict],
      ['Execution', official ? 'Trusted installation runtime' : 'Isolated integration runner'],
    ])}</aside></div>`;
}

function reviewActions(submission) {
  const errors = {
    'review-note': 'Record a reason with the decision.',
    'publisher-proof': 'Verify package control against this version and digest before publication.',
    'official-proof': 'Verify the trusted Platfolio release attestation against the submitted source.',
    'stale-review': 'Reload before deciding. The submitted release or review status changed.',
    'withdraw-confirm': 'Confirm the withdrawal impact before applying it.',
  };
  const pending = submission.status === 'pending';
  return `<form class="stack" data-form="review">
    <input type="hidden" name="expectedStatus" value="${escapeText(submission.status)}">
    <input type="hidden" name="expectedDigest" value="${escapeText(releaseDigest(submission))}">
    ${errors[route.event] ? notice('attention', 'Decision blocked', errors[route.event]) : ''}
    ${pending ? '' : notice('attention', 'Withdraw this exact release', 'New hub activation stops. Existing deployment and review records remain. A prior eligible catalog release can still be offered.')}
    ${pending && submission.ownership === 'manual' ? `<label class="confirm"><input type="checkbox" name="publisherConfirmed"${submission.challengeReady ? '' : ' disabled'}><span>I verified the one-time tag matches this exact version.</span></label>` : ''}
    ${pending ? '' : '<label class="confirm"><input type="checkbox" name="withdrawConfirmed"><span>I reviewed the effect on hub teams using this version.</span></label>'}
    <label class="field">Decision reason<textarea name="reason" required></textarea></label>
    <div class="actions">${pending ? '<button class="button primary" type="submit" value="approve">Approve and publish</button><button class="button secondary" type="submit" value="changes">Request changes</button>' :
      '<button class="button danger" type="submit" value="withdraw">Withdraw release</button>'}</div>
  </form>`;
}
