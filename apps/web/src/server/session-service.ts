import { runnerAttachmentHeader, webSessionAuthorization, webSessionPath, type WebSessionCommand, type WebSessionResults } from '@platfolio/web-session/protocol';
import { productApiOrigin } from './product.ts';

export async function webSession<C extends WebSessionCommand>(command: C): Promise<WebSessionResults[C['action']]> {
  const key = process.env.PLATFOLIO_WEB_SESSION_KEY;
  if (!key) throw new Error('Configure the installation web session service');
  const response = await fetch(new URL(webSessionPath, productApiOrigin()), {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8500),
    headers: { 'content-type': 'application/json', authorization: webSessionAuthorization(key),
      ...(command.action === 'begin' && command.handoff.runnerAttachment?.content ? { [runnerAttachmentHeader]: '1' } : {}) },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw new Error('The installation API could not process a web session');
  return response.json();
}
