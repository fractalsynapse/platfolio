import type { components } from '@platfolio/api-contract/product-types';
import { keycloakEmailRequest, type KeycloakEmailSource } from './email.ts';

type MailStatus = components['schemas']['MailStatus'];
type MailWrite = components['schemas']['MailWrite'];
type Failure = { status: 400 | 401 | 403 | 409 | 503 };

export function installationMail(source: KeycloakEmailSource) {
  const call = keycloakEmailRequest(source);
  async function read(credential: string): Promise<{ status: 200; body: MailStatus } | Failure> {
    const response = await call(credential, '/relay').catch(() => undefined);
    if (response?.status === 401) return { status: 401 };
    if (!response?.ok) return { status: 503 };
    const settings = await response.json().catch(() => undefined) as {
      canConfigure?: boolean; configured?: boolean; verified?: boolean;
      relay?: { host?: string; port?: number; user?: string; from?: string; transport?: 'tls' | 'starttls' };
    } | undefined;
    if (settings?.canConfigure === false) return { status: 403 };
    if (settings?.canConfigure !== true || typeof settings.configured !== 'boolean') return { status: 503 };
    if (!settings.configured) return { status: 200, body: { state: 'unconfigured' } };
    const relay = settings.relay;
    if (!relay || typeof relay.host !== 'string' || typeof relay.port !== 'number') return { status: 503 };
    const { host, port, user, from, transport } = relay;
    return { status: 200, body: { state: settings.verified ? 'ready' : 'unconfigured', host, port,
      ...(user ? { username: user } : {}), ...(from ? { from } : {}), ...(transport ? { transport } : {}) } };
  }
  async function verify(credential: string, input: MailWrite): Promise<'succeeded' | 'failed' | 'uncertain'> {
    const { username, ...settings } = input;
    const result = await call(credential, '/relay', { ...settings, user: username }, 20_000).catch(() => undefined);
    if (!result) return 'uncertain';
    if (result.status !== 204) return 'failed';
    const checked = await read(credential);
    if (checked.status !== 200) return 'uncertain';
    const { host, port, from, transport, username: savedUser, state } = checked.body;
    return host === input.host && port === input.port && savedUser === input.username && from === input.from &&
      transport === input.transport && state === 'ready' ? 'succeeded' : 'uncertain';
  }
  return { read, verify };
}
