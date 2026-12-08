import { html } from 'hono/html';
import type { verifySpokeRecovery } from '../../../../packages/workspaces/src/recovery-bundle.ts';

type Point = Awaited<ReturnType<typeof verifySpokeRecovery>>;
type HtmlEscapedString = ReturnType<typeof html>;
const description = 'Private workspace recovery';
const time = (value: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value)) + ' UTC';
const names = { database: 'Workspace configuration', identity: 'Local identity', vault: 'Vault', registry: 'Retained images', worker: 'Private worker state' };

function layout(title: string, content: HtmlEscapedString, owner = false, refresh = false) {
  return html`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
    <title>${title} · Platfolio</title><link rel="stylesheet" href="/assets/palette.css"><link rel="stylesheet" href="/assets/recovery.css">
    ${refresh ? html`<meta http-equiv="refresh" content="2">` : ''}
    </head><body><a class="skip" href="#main">Skip to content</a><header class="top"><div class="wrap">
      <img src="/assets/wordmark.png" alt="Platfolio" width="96"><span>Owner recovery</span>
    </div></header>
    ${owner ? html`<div class="scope"><div class="wrap"><strong>Private Platfolio</strong><div>${description}</div></div></div>` : ''}
    <main id="main" class="wrap page"><header class="heading"><h1>${title}</h1><p>${description}</p></header>${content}</main>
    <footer><div class="wrap">Platfolio</div></footer></body></html>`;
}

function facts(items: [string, string | HtmlEscapedString][]) {
  return html`<dl class="panel facts">${items.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`;
}
function notice(title: string, detail: string, kind: 'info' | 'attention' | 'success') {
  return html`<div class="notice ${kind}" role="status"><strong>${title}</strong><div>${detail}</div></div>`;
}
const link = (href: string, text: string) => html`<a href="${href}">${text}</a>`;
const primary = (href: string, text: string) => html`<a class="button primary" href="${href}">${text}</a>`;

export function ownerEntry(error?: string) {
  return layout('Recover a private workspace', html`
    ${notice('Use the workspace owner’s recovery code', 'Enter the code displayed by the recovery runner on your machine.', 'info')}
    ${error ? notice('Owner verification required', error, 'attention') : ''}
    <form method="post" action="/owner" class="actions owner-form">
      <label for="operator-code">Owner recovery code</label>
      <input id="operator-code" name="code" type="password" spellcheck="false" autocomplete="one-time-code" required>
      <button class="primary">Verify as workspace owner</button>
    </form>
    <h2>Recovery requirements</h2>
    ${facts([
      ['Workspace owner verification', 'Use the recovery code shown on the owner’s machine.'],
      ['Workspace backup', 'Review a verified copy from owner-controlled recovery storage.'],
      ['Recovery target', 'Prepare a fresh Compose project with the original runtime images.'],
    ])}`);
}

export function restorePoints(points: Point[], page: number) {
  const offset = page * 25;
  return layout('Choose a workspace restore point', html`
    ${notice('Owner verified', 'Restore points were read from your recovery storage. Each copy is checked before you review a restore.', 'success')}
    <h2>Restore points</h2>
    ${points.length ? html`<ul class="panel point-list">${points.slice(offset, offset + 25).map((point) => html`<li>
      <div><strong>${time(point.createdAt)}</strong><small>Workspace recovery copy</small></div>
      <a class="button" href="/points/${point.id}">Review point</a>
    </li>`)}</ul>` : html`<p>No recovery copies could be authenticated for this workspace.</p>`}
    <div class="actions">${page > 0 ? link('/points?page=' + (page - 1), 'Newer points') : ''}
      ${points.length > offset + 25 ? link('/points?page=' + (page + 1), 'Older points') : ''}</div>`, true);
}

export function pointPage(point: Point, options: { project?: string; digest?: string; error?: string } = {}) {
  const { project, digest, error } = options;
  const label = digest ? 'Review workspace restore' : 'Restore point';
  return layout(label, html`
    ${error ? notice('This restore point cannot be used', error, 'attention') : ''}
    <div class="columns"><section><h2>Backup record</h2>
    ${facts([
      ['Captured', time(point.createdAt)],
      ['Status', digest ? 'Copy and destination verified' : error ? 'Restore blocked' : 'Backup record authenticated'],
      ['Scope', [...Object.values(names)].join(', ')],
      ['Data change after restore', 'Writes after ' + time(point.createdAt) + ' may be absent.'],
      ...(project ? [['Destination project', project] as [string, string]] : []),
      ...(digest ? [['Reviewed plan', html`<code>${digest}</code>`] as [string, HtmlEscapedString]] : []),
    ])}
    ${digest ? html`<h2>Exact runtime images</h2>${facts(Object.entries(point.images).map(([part, image]) =>
      [names[part as keyof typeof names], html`<code>${image}</code>`]))}` : ''}
    <div class="actions">${error ? '' : digest ? html`<form method="post" action="/apply" class="approval">
      <input type="hidden" name="point" value="${point.id}"><input type="hidden" name="digest" value="${digest}">
      <label><input type="checkbox" name="confirm" value="yes" required> Restore this copy to ${project}</label>
      <button class="primary">Restore workspace storage</button>
    </form>` : html`<form method="post" action="/review"><input type="hidden" name="point" value="${point.id}">
      <button class="primary">Review workspace restore</button></form>`}
    ${link('/points', 'Back to restore points')}</div></section>
    <aside class="panel notes"><h2>Recovery notes</h2><p>Use the original Vault seal material with this copy.
      Recover separate application data before reopening those apps.</p>
      ${point.uncovered.length ? html`<p>${point.uncovered.length} additional mounts require separate recovery.</p>` : ''}
    </aside></div>`, true);
}

export function restoreResult(project: string, origin?: string) {
  return layout('Verify the recovered workspace', html`
    ${notice('Workspace storage restored', 'Start the selected project and verify the recovered address before changing DNS.', 'success')}
    <h2>Recovery checks</h2>
    ${facts([
      ['Destination project', project],
      ['Local sign-in', 'Sign in as the original owner.'],
      ['Secret storage', 'Confirm the recovered worker can read a saved Vault value.'],
      ['Registry', 'Cold-pull a retained image and confirm the original digest.'],
    ])}
    <div class="actions">${origin ? primary(origin, 'Open recovered workspace') : ''}${link('/points', 'Back to restore points')}</div>`, true);
}

export function restoreProgress(project: string) {
  return layout('Restoring workspace storage', html`
    ${notice('Restore in progress', 'The runner is rechecking the selected copy and writing it to the reviewed project.', 'info')}
    ${facts([['Destination project', project]])}
    <p>This page checks for the result automatically.</p>`, true, true);
}

export function refused(title: string, detail: string) {
  return layout(title, html`${notice(title, detail, 'attention')}<p>${link('/points', 'Back to restore points')}</p>`, true);
}
