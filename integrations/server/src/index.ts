import { openSshServerRunner } from './ssh.ts';
import { serverConnection, serverDeployment, observedDeployment, type ServerConnection, type ServerDeployment } from './contract.ts';
export type { ServerConnection, ServerDeployment } from './contract.ts';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/runtime-integration.ts';

export interface ServerRunner {
  /** The installation verifies this key before starting the brokered SSH session. */
  hostKey(target: ServerConnection): Promise<string>;
  /** Invoke the operator-installed Compose runner using a structured, scoped request. */
  invoke(target: ServerConnection, command: 'deploy' | 'status' | 'rollback', deployment: ServerDeployment): Promise<unknown>;
}

function connect(input: ServerConnection, runner: ServerRunner) {
  const target = serverConnection.parse(input);
  async function run(action: Parameters<ServerRunner['invoke']>[1], selected: ServerDeployment) {
    const plan = serverDeployment.parse(selected);
    if (await runner.hostKey(target) !== target.hostKeyFingerprint) throw new Error('SSH host key verification failed');
    const result = observedDeployment.parse(await runner.invoke(target, action, plan));
    if (result.project !== plan.project || result.planDigest !== plan.planDigest ||
        JSON.stringify([...result.images].sort()) !== JSON.stringify([...plan.images].sort())) {
      throw new Error('Server reported a different deployment');
    }
    return result;
  }
  return {
    deploy: (plan: ServerDeployment) => run('deploy', plan),
    status: (plan: ServerDeployment) => run('status', plan),
    rollback: (plan: ServerDeployment) => run('rollback', plan),
  };
}

export default defineRuntimeIntegration(() => ({ hosting: { connect, openSshServerRunner } }));
