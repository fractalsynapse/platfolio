import type { CustomerHostingCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import type { customerRegistryKeys } from './customer-registry-keys.ts';

type KeyAction = 'registry-keys-list' | 'registry-key-create' | 'registry-key-revoke' |
  'registry-ci-keys-list' | 'registry-ci-key-create' | 'registry-ci-key-revoke' |
  'registry-managed-keys' | 'registry-managed-key-issue' | 'registry-managed-key-revoke';
type KeyCommand = Extract<CustomerHostingCommand, { action: KeyAction }>;

export function customerRegistryCommands(registry: ReturnType<typeof customerRegistryKeys> | undefined, origin: URL | undefined) {
  const ci = origin && registry?.ci(origin);
  return async (command: KeyCommand, reply: (status: number, value: unknown) => void) => {
    if (!registry || !ci) return reply(409, null);
    switch (command.action) {
      case 'registry-keys-list':
        return reply(200, await registry.list(command.body));
      case 'registry-key-create': {
        const key = await registry.create(command.body.receipt, command.body.input.label);
        return reply(key ? 201 : 409, key ?? null);
      }
      case 'registry-key-revoke':
        return await registry.revoke(command.body.receipt, command.body.keyId) ? reply(200, true) : reply(404, null);
      case 'registry-ci-keys-list':
        return reply(200, await ci.list());
      case 'registry-ci-key-create':
        return reply(201, await ci.create(command.body));
      case 'registry-ci-key-revoke':
        return await ci.revoke(command.body.keyId) ? reply(200, true) : reply(404, null);
      case 'registry-managed-keys':
        return reply(200, await registry.managed.list());
      case 'registry-managed-key-issue': {
        const result = await registry.managed.issue({
          intent: command.body.intent, requestDigest: command.body.requestDigest,
          ...(command.body.receipt ? { receipt: command.body.receipt } : {}),
        });
        return reply(result.status, 'credential' in result ? result.credential : null);
      }
      case 'registry-managed-key-revoke':
        return await registry.managed.revoke(command.body.id) ? reply(200, true) : reply(404, null);
    }
  };
}
