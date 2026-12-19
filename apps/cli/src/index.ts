import { openCli } from '@platfolio/kernel/cli';
import type { CliContribution, CliExit, CliResult } from '../../../packages/contracts/src/cli.ts';

export async function runCli(argv: string[], options: {
  version: string;
  approved: ReadonlyMap<string, readonly string[]>;
  contributions: readonly CliContribution[];
  emit?: (line: string) => void;
}): Promise<CliExit> {
  const args = argv.filter(arg => arg !== '--json');
  const json = argv.includes('--json');
  const emit = options.emit ?? console.log;
  function report(result: CliResult) {
    const envelope = { schemaVersion: 1, code: result.code, observedAt: new Date().toISOString(),
      ...(result.value === undefined ? {} : { result: result.value }), ...(result.firstBlocker ? { firstBlocker: result.firstBlocker } : {}) };
    if (json) emit(JSON.stringify(envelope));
    else {
      if (result.value !== undefined) emit(typeof result.value === 'string' ? result.value : JSON.stringify(result.value, null, 2));
      if (result.firstBlocker) emit([result.firstBlocker.message, result.firstBlocker.remediation, result.firstBlocker.reviewUrl].filter(Boolean).join('\n'));
    }
    return result.exit;
  }
  let registry: Awaited<ReturnType<typeof openCli>> | undefined;
  try {
    registry = await openCli(options.approved, options.contributions);
    if (args.length === 1 && (args[0] === '--version' || args[0] === 'version')) {
      return report({ exit: 0, code: 'version', value: json ? { version: options.version } : 'platfolio ' + options.version });
    }
    const words = args.filter(arg => !['--help', '-h'].includes(arg));
    const command = [...registry.commands.values()].find(command => {
      const path = command.id.split('.');
      return path.every((word, index) => words[index] === word);
    });
    if (command && words.length === args.length) {
      const result = await command.run(args.slice(command.id.split('.').length), report);
      return result ? report(result) : 0;
    }
    const prefix = words.join('.');
    const matches = [...registry.commands.values()].filter(command => !prefix || command.id === prefix || command.id.startsWith(prefix + '.'));
    if (matches.length > 0 || args.includes('--help') || args.includes('-h')) {
      const help = (matches.length ? matches : [...registry.commands.values()]).map(command => ({
        command: 'platfolio ' + command.id.replaceAll('.', ' ') + (command.usage ? ' ' + command.usage : ''), summary: command.summary,
      }));
      return report({ exit: 0, code: 'help', value: json ? help : help.map(line => line.command + '\n  ' + line.summary).join('\n') });
    }
    return report({ exit: 2, code: 'invalid_command', firstBlocker: { message: 'Unknown Platfolio command.', remediation: 'Run platfolio --help.' } });
  } catch {
    return report({ exit: 1, code: 'cli_unavailable', firstBlocker: { message: 'Platfolio could not load the installed command contribution.' } });
  } finally {
    await registry?.close();
  }
}
