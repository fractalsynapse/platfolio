import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import type { CliContribution, CliResult } from '../../../packages/contracts/src/cli.ts';

const operations = ['list', 'check', 'build', 'add', 'update', 'remove'];
export const repositoryCommandIds = operations.map(id => 'plugin.' + id);

/** Keep source workspace commands available from the same binary. */
export function repositoryCli(): CliContribution {
  return { package: '@platfolio/cli', commands: operations.map(operation => ({
    id: 'plugin.' + operation,
    summary: 'Run the existing repository plugin ' + operation + ' command.',
    usage: '[ARGUMENTS]',
    async run(args): Promise<CliResult> {
      if (process.getuid?.() === 0) return { exit: 3, code: 'workspace_user_required', firstBlocker: {
        message: 'Run source workspace commands as the workspace user.' } };
      try {
        await access(join(process.cwd(), 'scripts', 'plugins.ts'));
        const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
          const child = spawn('pnpm', ['--silent', 'run', 'platfolio', '--', 'plugin', operation, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
          let stdout = '';
          let stderr = '';
          child.stdout.setEncoding('utf8').on('data', data => { stdout += data; if (stdout.length > 262144) child.kill(); });
          child.stderr.setEncoding('utf8').on('data', data => { stderr += data; if (stderr.length > 262144) child.kill(); });
          child.once('error', reject);
          child.once('close', code => resolve({ code, stdout, stderr }));
        });
        if (result.code === 0) return { exit: 0, code: 'workspace_command_complete', value: result.stdout.trimEnd() };
        return { exit: 1, code: 'workspace_command_failed', firstBlocker: { message: result.stderr.trim() || 'The workspace command failed.' } };
      } catch {
        return { exit: 4, code: 'workspace_unavailable', firstBlocker: { message: 'Open the Platfolio source workspace with pnpm available.' } };
      }
    },
  })) };
}
