import { discoverHubSignIn, hubAccountLinkState, type ShellContext } from '@platfolio/ui';

/** The popup has no opener. Only a response for this in-memory PKCE state can reach the pending link. */
export function relayHubAccountLink(): boolean {
  const { search, pathname } = globalThis.location;
  const state = hubAccountLinkState(new URLSearchParams(search));
  if (!state) return false;
  globalThis.history.replaceState(null, '', pathname);
  const channel = new BroadcastChannel(state);
  channel.postMessage(search);
  channel.close();
  globalThis.close();
  return true;
}

export function startHubAccountLink(shell: ShellContext) {
  const controller = new AbortController();
  return { result: linkHubAccount(shell, controller.signal), cancel: () => controller.abort() };
}

async function linkHubAccount(shell: ShellContext, cancelled: AbortSignal): Promise<void> {
  if (typeof BroadcastChannel !== 'function') throw new Error('Use a browser that supports opening a separate sign-in window.');
  if (!shell.auth.hasLocalSession()) throw new Error('Sign in with your private account to manage this link.');
  const popup = globalThis.open('about:blank', '_blank', 'popup');
  if (!popup) throw new Error('Allow pop-ups for this site and try again.');
  let channel: BroadcastChannel | undefined;
  try {
    popup.opener = null;
    const hub = await discoverHubSignIn(shell.transport);
    if (!hub) throw new Error('Hub sign-in is unavailable. Ask a workspace owner to check Connections.');
    const link = await shell.auth.beginHubLink(hub);
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(180_000)]);
    signal.throwIfAborted();
    if (popup.closed) throw new Error('The hub sign-in window closed. Try linking again.');
    channel = new BroadcastChannel(link.state);
    const receiver = channel;
    const response = new Promise<URLSearchParams>((resolve, reject) => {
      const stop = () => reject(new Error('Hub sign-in timed out. Try linking again.'));
      signal.addEventListener('abort', stop, { once: true });
      receiver.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (typeof data !== 'string') return;
        const params = new URLSearchParams(data);
        if (hubAccountLinkState(params) !== link.state) return;
        signal.removeEventListener('abort', stop);
        resolve(params);
      };
    });
    popup.location.replace(link.url);
    const hubIdentityProof = await link.finish(await response);
    signal.throwIfAborted();
    const saved = await shell.transport.call('linkMyHubIdentity', { params: {}, hubIdentityProof }, shell.auth, signal);
    if (!saved.ok) throw new Error(saved.error.status === 409
      ? 'This hub account is already linked elsewhere or hub sign-in was turned off. Check your hub account and try again.'
      : 'Couldn’t save the hub account link. Try again from your private account.');
  } finally {
    channel?.close();
    popup.close();
  }
}
