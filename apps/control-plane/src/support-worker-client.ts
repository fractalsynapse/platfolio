import { AgentConfigurationViewSchema, SupportWorkerLoginSchema, SupportWorkerStatusSchema } from '@platfolio/contracts';

export type SupportWorkerConnection = { origin: string; credential: string };

export function supportWorkerFromEnv(env: NodeJS.ProcessEnv): SupportWorkerConnection | undefined {
  const origin = env.PLATFOLIO_SUPPORT_WORKER_URL;
  const credential = env.PLATFOLIO_SUPPORT_WORKER_KEY;
  if (!origin && !credential) return;
  try {
    const url = new URL(origin ?? '');
    const internal = url.hostname.endsWith('.railway.internal') || ['127.0.0.1', 'localhost', 'support-worker'].includes(url.hostname);
    if ((url.protocol === 'https:' || (url.protocol === 'http:' && internal)) &&
      url.origin === origin && credential && /^[a-zA-Z0-9_-]{43}$/.test(credential)) {
      return { origin, credential };
    }
  } catch {
    // Refuse malformed configuration without printing credentials or URLs.
  }
  throw new Error('Set the private support worker origin and its scoped connection key');
}

export function supportWorkerClient(connection: SupportWorkerConnection, request: typeof fetch = fetch) {
  async function call(path: string, method: string, input?: unknown) {
    const response = await request(connection.origin + path, { method, redirect: 'error',
      headers: { authorization: 'Bearer ' + connection.credential, ...(input ? { 'content-type': 'application/json' } : {}) },
      ...(input ? { body: JSON.stringify(input) } : {}), signal: AbortSignal.timeout(5000) });
    if (input && (response.status === 400 || response.status === 409)) return response.status;
    if (!response.ok) throw new Error('The support worker could not complete the request');
    return await response.json() as unknown;
  }
  return {
    async configuration() { return AgentConfigurationViewSchema.parse(await call('/configuration', 'GET')); },
    async saveConfiguration(input: { revision: number; yaml: string }) {
      const result = await call('/configuration', 'PUT', input);
      return result === 400 || result === 409 ? result : AgentConfigurationViewSchema.parse(result);
    },
    async status() { return SupportWorkerStatusSchema.parse(await call('/status', 'GET')); },
    async disconnect() {
      const reply = await call('/connect', 'DELETE');
      if (!reply || typeof reply !== 'object' || !('disconnected' in reply) || reply.disconnected !== true) {
        throw new Error('The support worker could not confirm disconnection');
      }
    },
    async connect() {
      const login = SupportWorkerLoginSchema.parse(await call('/connect', 'POST'));
      if (new URL(login.verificationUrl).origin !== 'https://auth.openai.com') throw new Error('Invalid sign-in origin');
      return login;
    },
  };
}
