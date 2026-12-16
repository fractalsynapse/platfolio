import type { CustomerHostingCommand } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { ExtensionDescriptor, KernelContext } from '@platfolio/kernel';

export type Reply = (status: number, body: unknown) => void;
type Action = CustomerHostingCommand['action'];
type Handler<T = CustomerHostingCommand> = (command: T, reply: Reply) => void | Promise<void>;
export type RegisterCommand = <A extends Action>(
  actions: A | readonly A[], handle: Handler<Extract<CustomerHostingCommand, { action: A }>>,
) => void;

export const setupUnavailable = {
  error: 'launcher-setup-unavailable',
  message: 'Check OpenBao and Railway connection, then try again.',
};

export function installationCommands() {
  const handlers = new Map<Action, Handler>();
  function register(mount: (on: RegisterCommand) => void) {
    const registered = new Set<Action>();
    const remove = () => registered.forEach(action => handlers.delete(action));
    try {
      mount((actions, handle) => {
        for (const action of typeof actions === 'string' ? [actions] : actions) {
          if (handlers.has(action)) throw new Error('Duplicate installation command ' + action);
          // Dispatch uses the command's validated discriminator as the lookup key.
          handlers.set(action, handle as Handler);
          registered.add(action);
        }
      });
    } catch (error) {
      remove();
      throw error;
    }
    return remove;
  }
  return {
    register,
    group(id: string, mount: (register: RegisterCommand, ctx: KernelContext) => void,
      requires: readonly string[] = []): ExtensionDescriptor {
      return { id, requires, onBoot: ctx => register(on => mount(on, ctx)) };
    },
    async dispatch(command: CustomerHostingCommand, reply: Reply) {
      const handle = handlers.get(command.action);
      if (!handle) { reply(404, null); return; }
      await handle(command, reply);
    },
  };
}
