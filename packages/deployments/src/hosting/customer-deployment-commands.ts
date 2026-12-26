import type { CustomerHostingCommand, HostingTarget, InfraProvider } from '../../../contracts/src/index.ts';
import { HostingProjectNotFound } from '../../../contracts/src/infra.ts';
import { appSecretPurpose } from '../../../workspaces/src/recovery-crypto.ts';
import type { privateRailwayExecution } from './private-railway-execution.ts';
import type { customerOpenBao } from './customer-openbao.ts';

import { sharedCredentialProvisionerInput } from '../../../contracts/src/deployment-dependency.ts';

type AppCommand = Extract<CustomerHostingCommand, {
  action: 'hosting-apply' | 'hosting-observe' | 'hosting-remove' | 'hosting-redeploy' |
    'hosting-secret-presence' | 'hosting-secret-place' | 'hosting-draft-secret-presence' |
    'hosting-draft-secret-save' | 'hosting-app-domains';
}>;

export function customerDeploymentCommands(team: string,
  hosting: Pick<ReturnType<typeof privateRailwayExecution>, 'appSecretConfiguration' | 'observeSettled' | 'appDomains'>,
  bind: (target: HostingTarget) => InfraProvider | undefined,
  bao: Pick<ReturnType<typeof customerOpenBao>, 'decryptHandoff' | 'appSecrets'>) {
  return async (command: AppCommand): Promise<{ status: number; body?: unknown }> => {
    const target = command.action === 'hosting-observe' ? command.body : command.body.target;
    if (target.teamId !== team) return { status: 404 };
    switch (command.action) {
      case 'hosting-app-domains': {
        const body = await hosting.appDomains(command.body);
        return body ? { status: 200, body } : { status: 404 };
      }
      case 'hosting-secret-presence': {
        const body = await hosting.appSecretConfiguration(command.body, command.body.secrets);
        return body ? { status: 200, body } : { status: 404 };
      }
      case 'hosting-draft-secret-presence': {
        const { environment, secrets } = command.body;
        const body = await Promise.all(secrets.map(async ({ name, services }) => {
          const values = await Promise.all(services.map((service) => bao.appSecrets.read({
            appId: target.id, environment, name,
          }, service)));
          return { name, status: values.every(Boolean) ? 'set' : 'missing' };
        })).catch(() => undefined);
        return body ? { status: 200, body } : { status: 503 };
      }
      case 'hosting-draft-secret-save':
      case 'hosting-secret-place': {
        const { envelope, secret, requestKey, environment } = command.body;
        if (secret.name === sharedCredentialProvisionerInput) return { status: 422 };
        let value: string;
        try {
          value = bao.decryptHandoff(appSecretPurpose({ teamId: team, appId: target.id, environment, name: secret.name, requestKey }), envelope);
        } catch { return { status: 422 }; }
        if (!value.trim() || value.includes('${{') || value.includes('\0')) return { status: 422 };
        if (command.action === 'hosting-secret-place' &&
            !await hosting.appSecretConfiguration(command.body, [secret])) return { status: 404 };
        try {
          await bao.appSecrets.save({ appId: target.id, environment, name: secret.name }, { services: secret.services, value });
        } catch { return { status: 503 }; }
        if (command.action === 'hosting-draft-secret-save') {
          const address = { appId: target.id, environment, name: secret.name };
          const values = await Promise.all(secret.services.map((service) => bao.appSecrets.read(address, service))).catch(() => undefined);
          return values?.every((saved) => saved === value)
            ? { status: 200, body: [{ name: secret.name, status: 'set' }] } : { status: 503 };
        }
        const body = await hosting.appSecretConfiguration(command.body, [secret], value);
        return body ? { status: 200, body } : { status: 404 };
      }
      default: {
        const plugin = bind(target);
        if (!plugin) return { status: 404 };
        if (command.action === 'hosting-apply') return { status: 200, body: await plugin.applyPlan(command.body.plan) };
        if (command.action === 'hosting-observe') {
          try { return { status: 200, body: await (command.body.settledOnly ? hosting.observeSettled(target) : plugin.readState(target.id)) }; }
          catch (error) {
            if (!(error instanceof Error && error.name === HostingProjectNotFound.name)) throw error;
            return { status: 204 };
          }
        }
        if (command.action === 'hosting-remove') return { status: 200, body: await plugin.deleteInstance(target.id, command.body.options) };
        const { environment, service } = command.body;
        return { status: 200, body: await plugin.redeploy?.({ instanceId: target.id, environment, ...(service === undefined ? {} : { service }) }) };
      }
    }
  };
}
