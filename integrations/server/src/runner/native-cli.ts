import { runPlatfolio } from '../../../../apps/cli/src/gateway.ts';
import { loadRunnerContract } from './config.ts';
import { runnerCli } from './cli.ts';
import { runnerVersion } from './preflight.ts';

export async function runNativeCli(args: string[]) {
  try {
    process.exitCode = await runPlatfolio(args, runnerVersion, await loadRunnerContract(), [runnerCli()]);
  } catch {
    process.exitCode = 1;
    if (args.includes('--json')) console.log(JSON.stringify({ schemaVersion: 1, code: 'contract_unavailable', observedAt: new Date().toISOString(),
      firstBlocker: { message: 'The installed Platfolio command contract could not be read.' } }));
    else console.error('The installed Platfolio command contract could not be read.');
  }
}
