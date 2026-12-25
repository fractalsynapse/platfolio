import type { SupportAttachment, SupportReport } from '@platfolio/api-contract/generated/types';

const widget = document.querySelector<HTMLElement>('[data-feedback-widget]');
if (widget) mountWidget(widget);

function mountWidget(root: HTMLElement) {
  const parentOrigin = root.dataset.parentOrigin!;
  const project = root.dataset.project!;
  const status = root.querySelector<HTMLElement>('[data-feedback-status]')!;
  const form = root.querySelector<HTMLFormElement>('[data-feedback-submit]')!;
  const list = root.querySelector<HTMLElement>('[data-feedback-list]')!;
  const send = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  let session: string | undefined;
  let hostPath = '/';
  let draftId = crypto.randomUUID();
  let pending = false;

  function request(token: string, input: object) {
    return fetch('/embed/support/' + encodeURIComponent(project) + '/transport', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(input),
    });
  }

  window.addEventListener('message', async event => {
    if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== 'platfolio-feedback-handoff') return;
    if (pending || typeof event.data.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(event.data.code)) return;
    const issuer = event.origin === root.dataset.hubOrigin ? 'hub' : 'private';
    const path = event.data.path;
    hostPath = typeof path === 'string' && /^\/(?!\/)[^?#\\\x00-\x1f]{0,511}$/.test(path) ? path : '/';
    pending = true;
    try {
      const response = await request(event.data.code, { action: 'session', origin: parentOrigin, issuer });
      if (!response.ok) throw new Error('handoff');
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || !('sessionCredential' in body) ||
          typeof body.sessionCredential !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.sessionCredential)) throw new Error('session');
      session = body.sessionCredential;
      send.disabled = false;
      status.textContent = '';
      window.parent.postMessage({ type: 'platfolio-feedback-connected' }, parentOrigin);
    } catch {
      status.textContent = 'Feedback could not connect. Close and reopen Feedback to try again.';
      window.parent.postMessage({ type: 'platfolio-feedback-retry' }, parentOrigin);
    }
    finally { pending = false; }
  });
  if (window.parent !== window) window.parent.postMessage({ type: 'platfolio-feedback-ready' }, parentOrigin);
  else status.textContent = 'Open Feedback from a signed-in Platfolio page.';

  async function showReports() {
    if (!session) return;
    list.replaceChildren();
    const response = await request(session, { action: 'list' }).catch(() => undefined);
    if (!response?.ok) {
      status.textContent = 'Feedback could not load. Reopen Feedback to refresh your session.';
      return;
    }
    const rows = await response.json() as SupportReport[];
    if (!rows.length) list.textContent = 'No feedback yet.';
    for (const report of rows) {
      const card = document.createElement('article');
      const title = document.createElement('h2');
      title.textContent = report.message;
      const state = document.createElement('p');
      state.textContent = report.status.replaceAll('-', ' ');
      if (report.proposalId) {
        const proposal = document.createElement('a');
        proposal.href = new URL('/proposals/' + encodeURIComponent(report.proposalId), root.dataset.hubOrigin).href;
        proposal.target = '_blank';
        proposal.rel = 'noopener noreferrer';
        proposal.textContent = report.milestone?.release ? 'View delivery evidence' : 'View public proposal';
        state.append(' · ', proposal);
      }
      card.append(title, state);
      for (const entry of report.history.slice(1)) {
        if (!entry.message) continue;
        const message = document.createElement('p');
        message.textContent = (entry.by === 'maintainer' ? 'Support: ' : 'You: ') + entry.message;
        card.append(message);
      }
      if (!['closed', 'proposed'].includes(report.status) && report.type !== 'general-feedback') {
        const spend = document.createElement('form');
        const label = document.createElement('label');
        const amount = document.createElement('input');
        amount.type = 'number';
        amount.min = '0';
        amount.max = '100';
        amount.step = '1';
        amount.value = '1';
        amount.required = true;
        label.append('Priority credits (0 withdraws unused credits)', amount);
        const button = document.createElement('button');
        button.type = 'submit';
        button.className = 'button secondary';
        button.textContent = 'Review priority credits';
        const link = document.createElement('a');
        link.hidden = true;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Open credit review';
        spend.append(label, button, link);
        const requestIds = new Map<number, string>();
        spend.addEventListener('submit', async event => {
          event.preventDefault();
          if (!session || button.disabled) return;
          const credits = amount.valueAsNumber;
          const requestId = requestIds.get(credits) ?? crypto.randomUUID();
          requestIds.set(credits, requestId);
          button.disabled = true;
          link.hidden = true;
          try {
            const response = await request(session, { action: 'priority', id: report.id, payload: { credits, requestId } });
            if (!response.ok) throw new Error('priority review');
            const { href } = await response.json() as { href?: string };
            const destination = href && URL.parse(href);
            if (!destination || destination.origin !== root.dataset.hubOrigin ||
                !destination.pathname.startsWith('/priority-credits/feedback/')) throw new Error('review destination');
            link.href = destination.href;
            link.hidden = false;
            requestIds.delete(credits);
          } catch { status.textContent = 'Platfolio couldn’t open the credit review. Try again after checking your linked account.'; }
          finally { button.disabled = false; }
        });
        card.append(spend);
      }
      if (report.status !== 'closed') {
        const reply = document.createElement('form');
        const label = document.createElement('label');
        const field = document.createElement('textarea');
        field.required = true;
        field.maxLength = 4000;
        label.append('Reply', field);
        const button = document.createElement('button');
        button.type = 'submit';
        button.className = 'button secondary';
        button.textContent = 'Send reply';
        reply.append(label, button);
        const id = crypto.randomUUID();
        reply.addEventListener('submit', async event => {
          event.preventDefault();
          if (!session || !field.value.trim() || button.disabled) return;
          button.disabled = true;
          const result = await request(session, { action: 'reply', id: report.id, payload: { id, message: field.value.trim() } }).catch(() => undefined);
          if (result?.ok) { status.textContent = 'Reply sent.'; await showReports(); }
          else { status.textContent = 'The reply could not be sent. Try again.'; button.disabled = false; }
        });
        card.append(reply);
      }
      list.append(card);
    }
  }
  for (const tab of root.querySelectorAll<HTMLButtonElement>('[data-feedback-tab]')) {
    tab.addEventListener('click', () => {
      for (const sibling of root.querySelectorAll('[data-feedback-tab]')) sibling.setAttribute('aria-pressed', String(sibling === tab));
      form.hidden = tab.dataset.feedbackTab === 'list';
      list.hidden = !form.hidden;
      if (!list.hidden) void showReports();
    });
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!session || send.disabled) return;
    const data = new FormData(form);
    const files = data.getAll('files').filter((file): file is File => file instanceof File && file.size > 0);
    if (files.length > 2 || files.some(file => file.size > 294_912 || file.name.length > 100 ||
      !['image/png', 'image/jpeg', 'text/plain'].includes(file.type))) {
      status.textContent = 'Choose up to two supported files of 288 KiB each.';
      return;
    }
    send.disabled = true;
    try {
      const attachments = await Promise.all(files.map(async (file): Promise<SupportAttachment> => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const chunks: string[] = [];
        for (let offset = 0; offset < bytes.length; offset += 8192) chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
        return { name: file.name, type: file.type as SupportAttachment['type'], data: btoa(chunks.join('')) };
      }));
      const response = await request(session, { action: 'submit', payload: { id: draftId,
        type: data.get('type'), message: data.get('message'), path: hostPath, attachments } });
      if (!response.ok) throw new Error('submission');
      draftId = crypto.randomUUID();
      form.reset();
      status.textContent = 'Feedback sent.';
    } catch { status.textContent = 'Feedback could not be sent. Your draft is still here.'; }
    finally { send.disabled = false; }
  });
}
