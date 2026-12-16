import { z } from 'zod';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/runtime-integration.ts';

const pinnedImage = z.string().regex(/^\S+@sha256:[a-f0-9]{64}$/);
const connection = z.strictObject({
  host: z.string().max(253).regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/),
  port: z.number().int().min(1).max(65535),
  user: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/),
  hostKeyFingerprint: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/),
  credentialRef: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
});
const deployment = z.strictObject({
  project: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  images: z.array(pinnedImage).min(1).max(128),
  planDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
const observedDeployment = deployment.extend({ state: z.enum(['healthy', 'degraded', 'stopped']) });
type Connection = z.infer<typeof connection>;
type Deployment = z.infer<typeof deployment>;

interface ServerRunner {
  /** The installation verifies this key before starting the brokered SSH session. */
  hostKey(target: Connection): Promise<string>;
  /** Invoke the operator-installed Compose runner using a structured, scoped request. */
  invoke(target: Connection, command: 'deploy' | 'status' | 'rollback', deployment: Deployment): Promise<unknown>;
}

function connect(input: Connection, runner: ServerRunner) {
  const target = connection.parse(input);
  async function run(action: Parameters<ServerRunner['invoke']>[1], selected: Deployment) {
    const plan = deployment.parse(selected);
    if (await runner.hostKey(target) !== target.hostKeyFingerprint) throw new Error('SSH host key verification failed');
    const result = observedDeployment.parse(await runner.invoke(target, action, plan));
    if (result.project !== plan.project || result.planDigest !== plan.planDigest ||
        JSON.stringify([...result.images].sort()) !== JSON.stringify([...plan.images].sort())) {
      throw new Error('Server reported a different deployment');
    }
    return result;
  }
  return {
    deploy: (plan: Deployment) => run('deploy', plan),
    status: (plan: Deployment) => run('status', plan),
    rollback: (plan: Deployment) => run('rollback', plan),
  };
}

export default defineRuntimeIntegration(() => ({ hosting: { connect } }));
