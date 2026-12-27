import type { components } from '@platfolio/api-contract/product-types';
type Model = components['schemas'];

const widget = document.querySelector<HTMLElement>('[data-feedback-widget]');
if (widget) mountWidget(widget);

function mountWidget(root: HTMLElement) {
  const parentOrigin = root.dataset.parentOrigin!;
  const project = root.dataset.project!;
  const hub = root.dataset.hubOrigin!;
  const external = root.dataset.external === 'true';
  const frameNonce = crypto.randomUUID();
  const status = root.querySelector<HTMLElement>('[data-feedback-status]')!;
  const form = root.querySelector<HTMLFormElement>('[data-feedback-submit]')!;
  const list = root.querySelector<HTMLElement>('[data-feedback-list]')!;
  const send = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  let session: string | undefined;
  let hostPath = '/';
  let draftId = crypto.randomUUID();
  let pending = false;
  const staged = new WeakMap<File, { key: string; attachmentId?: string }>();
  const filesInput = form.querySelector<HTMLInputElement>('[name=files]')!;
  let files: File[] = [];
  filesInput.addEventListener('change', () => { files = [...(filesInput.files ?? [])]; });
  let screenshot: File | undefined;

  function request(token: string, input: object) {
    return fetch('/embed/support/' + encodeURIComponent(project) + '/transport', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(input),
    });
  }

  const connectButton = root.querySelector<HTMLButtonElement>('[data-feedback-sign-in]');
  let popup: Window | null = null;
  let nonce: string | undefined;
  connectButton?.addEventListener('click', () => {
    nonce = crypto.randomUUID();
    const url = new URL('/feedback-connect', hub);
    url.search = new URLSearchParams({ project, origin: parentOrigin, nonce, frameNonce }).toString();
    popup = window.open(url, '_blank', 'popup,width=600,height=650');
    if (!popup) status.textContent = 'Allow a pop-up to connect your Platfolio account.';
  });

  function updatePath(path: unknown) {
    if (typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') && path.length <= 512 &&
        ![...path].some(char => char === '?' || char === '#' || char === String.fromCharCode(92) || char.charCodeAt(0) < 32)) hostPath = path;
  }

  async function connect(code: unknown, issuer: 'private' | 'hub') {
    if (pending || typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) return;
    pending = true;
    try {
      const response = await request(code, { action: 'session', origin: parentOrigin, issuer, frameNonce });
      if (response.status === 403) {
        form.hidden = true;
        list.hidden = true;
        root.querySelector('nav')!.hidden = true;
        connectButton?.setAttribute('hidden', '');
        status.setAttribute('role','alert');
        status.textContent = 'Feedback is unavailable on this site. Open the project from an approved address to try again.';
        return;
      }
      if (!response.ok) throw new Error('handoff');
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || !('sessionCredential' in body) ||
          typeof body.sessionCredential !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.sessionCredential)) throw new Error('session');
      session = body.sessionCredential;
      send.disabled = false;
      const context = 'pageContext' in body && Array.isArray(body.pageContext) ? body.pageContext : [];
      status.textContent = context.length && context.every(value => typeof value === 'string')
        ? ['Page', ...context].join(' · ') : '';
      connectButton?.setAttribute('hidden', '');
      window.parent.postMessage({ type: 'platfolio-feedback-connected' }, parentOrigin);
    } catch {
      status.textContent = external ? 'Feedback could not connect. Try connecting again.' : 'Feedback could not connect. Close and reopen Feedback to try again.';
      window.parent.postMessage({ type: 'platfolio-feedback-retry' }, parentOrigin);
    } finally { pending = false; }
  }

  window.addEventListener('message', event => {
    if (external && popup && event.source === popup && event.origin === hub && nonce &&
        event.data?.type === 'platfolio-feedback-hub-grant' && event.data.nonce === nonce) {
      popup = null;
      nonce = undefined;
      void connect(event.data.code, 'hub');
      return;
    }
    if (event.source !== window.parent || event.origin !== parentOrigin) return;
    if (event.data?.type === 'platfolio-feedback-screenshot' && event.data.image instanceof Blob &&
        event.data.image.type === 'image/png' && event.data.image.size <= 8 * 1024 * 1024) {
      screenshot = new File([event.data.image], 'redacted-screenshot.png', { type: 'image/png' });
      root.querySelector<HTMLElement>('[data-feedback-screenshot]')!.hidden = false;
    } else if (external && event.data?.type === 'platfolio-feedback:host') {
      updatePath(event.data.path);
    } else if (!external && event.data?.type === 'platfolio-feedback-handoff') {
      updatePath(event.data.path);
      void connect(event.data.code, event.origin === hub ? 'hub' : 'private');
    }
  });
  if (window.parent !== window) {
    window.parent.postMessage({ type: external ? 'platfolio-feedback:ready' : 'platfolio-feedback-ready', nonce: frameNonce }, parentOrigin);
  } else status.textContent = 'Open Feedback from a page with the feedback panel.';

  async function showReports(cursor?: string) {
    if (!session) return;
    const response = await request(session, { action: 'list', payload: cursor }).catch(() => undefined);
    if (!response?.ok) {
      status.textContent = 'Feedback could not load. Reopen Feedback to refresh your session.';
      return;
    }
    list.replaceChildren();
    const page = await response.json() as Model['FeedbackPage'];
    if (!page.items.length) list.textContent = 'No feedback yet.';
    for (const entry of page.items) {
      const card = document.createElement('article');
      const title = document.createElement('button');
      title.type = 'button';
      title.className = 'button secondary';
      title.textContent = entry.message.length > 140 ? entry.message.slice(0, 137) + '…' : entry.message;
      title.addEventListener('click', () => void showReport(entry.id, cursor));
      const state = document.createElement('p');
      state.textContent = entry.status.replaceAll('_', ' ');
      card.append(title, state);
      list.append(card);
    }
    if (page.nextCursor) {
      const more = document.createElement('button');
      more.type = 'button';
      more.textContent = 'More reports';
      more.addEventListener('click', () => void showReports(page.nextCursor));
      list.append(more);
    }
  }

  async function showReport(id: string, listCursor?: string, messagesCursor?: string) {
    if (!session) return;
    const [detail, thread] = await Promise.all([
      request(session, { action: 'detail', id }),
      request(session, { action: 'messages', id, payload: messagesCursor }),
    ]).catch(() => []);
    if (!detail?.ok || !thread?.ok) {
      status.textContent = 'Platfolio couldn’t load this report. Try again.';
      return;
    }
    const report = await detail.json() as Model['Feedback'];
    const messages = await thread.json() as Model['ThreadMessagePage'];
    list.replaceChildren();
    const back = document.createElement('button');
    back.type = 'button';
    back.textContent = 'Back to my feedback';
    back.addEventListener('click', () => void showReports(listCursor));
    const card = document.createElement('article');
    const title = document.createElement('h2');
    title.textContent = report.message;
    const state = document.createElement('p');
    state.textContent = report.status.replaceAll('_', ' ');
    if (report.proposalId) {
      const proposal = document.createElement('a');
      proposal.href = new URL('/proposals/' + encodeURIComponent(report.proposalId), hub).href;
      proposal.target = '_blank';
      proposal.rel = 'noopener noreferrer';
      proposal.textContent = report.status === 'delivered' ? 'View delivery evidence' : 'View public proposal';
      state.append(' · ', proposal);
    }
    if (report.priorityCredits) {
      state.append(' · ' + report.priorityCredits.state.replaceAll('_', ' '));
      if (report.priorityCredits.activeCredits) state.append(' · ' + report.priorityCredits.activeCredits + ' priority credits');
    }
    card.append(title, state);
    for (const file of report.attachments ?? []) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button secondary';
      button.textContent = 'Download ' + file.name;
      button.addEventListener('click', async () => {
        if (!session) return;
        const result = await request(session, { action: 'attachment', id, payload: file.id }).catch(() => undefined);
        if (!result?.ok) {
          status.textContent = 'This attachment is unavailable.';
          return;
        }
        const url = URL.createObjectURL(await result.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      });
      card.append(button);
    }
    for (const entry of messages.items) {
      const message = document.createElement('p');
      message.textContent = (entry.authorKind === 'reporter' ? 'You: ' : 'Support: ') + entry.message;
      card.append(message);
    }
    if (messages.nextCursor) {
      const more = document.createElement('button');
      more.type = 'button';
      more.textContent = 'More messages';
      more.addEventListener('click', () => void showReport(id, listCursor, messages.nextCursor));
      card.append(more);
    }
      if (['received', 'clarification_needed', 'under_review'].includes(report.status) && report.kind !== 'other') {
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
          if (result?.ok) { status.textContent = 'Reply sent.'; await showReport(report.id, listCursor); }
          else { status.textContent = 'The reply could not be sent. Try again.'; button.disabled = false; }
        });
        card.append(reply);
      }
      list.append(back, card);
  }
  for (const tab of root.querySelectorAll<HTMLButtonElement>('[data-feedback-tab]')) {
    tab.addEventListener('click', () => {
      for (const sibling of root.querySelectorAll('[data-feedback-tab]')) sibling.setAttribute('aria-pressed', String(sibling === tab));
      form.hidden = tab.dataset.feedbackTab === 'list';
      list.hidden = !form.hidden;
      if (!list.hidden) void showReports();
    });
  }
  const screenshotControl = root.querySelector<HTMLElement>('[data-feedback-screenshot]')!;
  screenshotControl.querySelector('button')!.addEventListener('click', () => {
    screenshot = undefined;
    screenshotControl.hidden = true;
  });

  async function upload(file: File, redacted: boolean, token: string) {
    const item = staged.get(file) ?? { key: crypto.randomUUID() };
    staged.set(file, item);
    if (!item.attachmentId) {
      const form = new FormData();
      form.append('file', file);
      if (redacted) form.append('screenshotRedacted', 'true');
      const response = await fetch('/embed/support/' + encodeURIComponent(project) + '/transport?upload', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Idempotency-Key': item.key }, body: form,
      });
      if (!response.ok) throw new Error('attachment');
      const data = await response.json() as { id?: string };
      if (!data.id || !/^[0-9a-f-]{36}$/.test(data.id)) throw new Error('attachment');
      item.attachmentId = data.id;
    }
    return item.attachmentId;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!session || send.disabled) return;
    const token = session;
    const data = new FormData(form);
    const selected = [...files];
    if (screenshot) selected.push(screenshot);
    if (selected.length > 8 || selected.reduce((sum, file) => sum + file.size, 0) > 16 * 1024 * 1024 ||
        selected.some(file => file.size > 8 * 1024 * 1024 || file.name.length > 140 ||
        !['image/png', 'image/jpeg', 'text/plain'].includes(file.type))) {
      status.textContent = 'Choose up to eight PNG, JPEG or text files. Each file can be up to 8 MiB and the total can be up to 16 MiB.';
      return;
    }
    send.disabled = true;
    try {
      const attachmentIds: string[] = [];
      for (const file of selected) attachmentIds.push(await upload(file, file === screenshot, token));
      const type = data.get('type');
      const response = await request(token, { action: 'submit', id: draftId, payload: {
        kind: type === 'general-feedback' ? 'other' : type, message: data.get('message'),
        context: { path: hostPath, origin: parentOrigin }, attachmentIds,
      } });
      if (!response.ok) throw new Error('submission');
      draftId = crypto.randomUUID();
      form.reset();
      files = [];
      screenshot = undefined;
      screenshotControl.hidden = true;
      status.textContent = 'Feedback sent.';
    } catch { status.textContent = 'Feedback could not be sent. Your draft is still here. Retry or remove an attachment.'; }
    finally { send.disabled = false; }
  });
}
