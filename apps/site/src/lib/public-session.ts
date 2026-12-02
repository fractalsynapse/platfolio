import { beginPublicSessionCheck, discoverPublicHubSignIn, type BrowserAuthSource } from '@platfolio/ui';
import { browserCapabilities } from './browser-capabilities.ts';
import { endpointsForIsland, runtimeConfigFrom, type SitePublicConfig } from './site-config.ts';

function sessionFrame(header: HTMLElement, url: string, origin: string) {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Session check';
  frame.src = url;
  return new Promise<string | undefined>((resolve) => {
    const listening = new AbortController();
    const finish = (value?: string) => {
      listening.abort();
      resolve(value);
    };
    const deadline = AbortSignal.timeout(6_000);
    globalThis.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.origin === origin && event.source === frame.contentWindow && typeof event.data === 'string') {
        finish(event.data);
      }
    }, { signal: listening.signal });
    deadline.addEventListener('abort', () => finish(), { once: true, signal: listening.signal });
    header.append(frame);
  }).finally(() => frame.remove());
}

export async function updatePublicHeader(header: HTMLElement, config: SitePublicConfig, auth?: BrowserAuthSource): Promise<boolean> {
  const endpoints = endpointsForIsland(config, runtimeConfigFrom(globalThis));
  const anonymous = header.querySelector<HTMLElement>('[data-anonymous-session]');
  const workspace = header.querySelector<HTMLElement>('[data-workspace-session]');
  const hub = header.querySelector<HTMLElement>('[data-hub-session]');
  if (!anonymous || !workspace) return false;

  let signedIn = false;
  try {
    const check = auth ? {
      url: await auth.begin(undefined, 'resume'),
      finish: (query: string) => auth.complete(new URLSearchParams(query)),
    } : await beginPublicSessionCheck(endpoints, browserCapabilities());
    const query = await sessionFrame(header, check.url, globalThis.location.origin);
    const outcome = query ? await check.finish(query) : undefined;
    signedIn = outcome === 'signed-in';
    if (outcome === 'interaction-required') {
      // A blocked issuer cookie can look like a logged-out session to a framed request.
      const issuer = new URL(endpoints.issuerBaseUrl);
      const firstParty = issuer.hostname === globalThis.location.hostname && issuer.protocol === globalThis.location.protocol;
      const cookieCheck = issuer.href.replace(/\/$/, '') + '/protocol/openid-connect/3p-cookies/step1.html';
      if (firstParty || await sessionFrame(header, cookieCheck, issuer.origin) === 'supported') {
        anonymous.hidden = false;
        if (hub && endpoints.installationRole === 'private') {
          void discoverPublicHubSignIn(endpoints.apiBaseUrl).then(option => { hub.hidden = !option; }).catch(() => {});
        }
        return false;
      }
    }
  } catch {
    // The header stays neutral when the browser cannot establish the issuer session.
  }
  workspace.hidden = false;
  return signedIn;
}
