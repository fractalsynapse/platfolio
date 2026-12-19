import { Context } from 'cordis';
import type { CliCommand, CliContribution } from '../../contracts/src/cli.ts';

export async function openCli(approved: ReadonlyMap<string, readonly string[]>, contributions: readonly CliContribution[]) {
  const context = new Context();
  const commands = new Map<string, CliCommand>();
  const declared = new Set<string>();
  for (const contribution of contributions) {
    const ids = approved.get(contribution.package);
    const offered = new Set(contribution.commands.map(command => command.id));
    if (!ids || offered.size !== contribution.commands.length || offered.size !== ids.length ||
        ids.some(id => !offered.has(id) || declared.has(id))) {
      throw new Error('CLI commands do not match the approved contribution for ' + contribution.package);
    }
    for (const id of ids) declared.add(id);
  }
  const fibers = contributions.map(contribution => context.plugin(() => {
    for (const command of contribution.commands) commands.set(command.id, command);
    return async () => {
      for (const command of contribution.commands) commands.delete(command.id);
      await contribution.dispose?.();
    };
  }));
  async function close() {
    await Promise.all(fibers.map(fiber => fiber.dispose()));
  }
  try { await Promise.all(fibers); }
  catch (error) { await close(); throw error; }
  return { commands, close };
}
