import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime, SpokeHosting } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime & SpokeHosting,
  'identityCommands'>;

export function registerIdentity(on: RegisterCommand, dependencies: Dependencies) {
  const { identityCommands } = dependencies;
  on('service-binding-provider', async (command, reply) => {
    return identityCommands.peer(command.body, reply);
  });
  on('service-binding-consumer', async (command, reply) => {
    return identityCommands.consume(command.body, reply);
  });
  on('service-binding-successor', async (command, reply) => {
    return identityCommands.successor(command.body, reply);
  });
  on(['read-app-access-authority', 'read-provisioned-app-access'], async (command, reply) => {
    return identityCommands.appAccess(command.body, reply);
  });
  on(['app-access-grants', 'provisioned-app-access-grants'], async (command, reply) => {
    return identityCommands.appAccessGrants(command.body, reply);
  });
  on('app-sign-in-recovery', async (command, reply) => {
    return identityCommands.appRecovery(command.body, reply);
  });
  on('service-identity-provider', async (command, reply) => {
    return identityCommands.setup(command.body, reply);
  });
}
