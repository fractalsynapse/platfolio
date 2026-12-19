import { runPlatfolio } from '../../../../apps/cli/src/gateway.ts';
import { loadRunnerContract } from './config.ts';
import { runnerCli } from './cli.ts';
import { runnerVersion } from './preflight.ts';

async function main() {
  process.exitCode = await runPlatfolio(process.argv.slice(2), runnerVersion, await loadRunnerContract(), [runnerCli()]);
}

void main().catch(() => {
  process.exitCode = 1;
  if (process.argv.includes('--json')) console.log(JSON.stringify({ schemaVersion: 1, code: 'contract_unavailable', observedAt: new Date().toISOString(),
    firstBlocker: { message: 'The installed Platfolio command contract could not be read.' } }));
  else console.error('The installed Platfolio command contract could not be read.');
});
