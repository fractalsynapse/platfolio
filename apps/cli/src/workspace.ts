import { readFile } from 'node:fs/promises';
import { loadSpec } from '../../../packages/api-contract/src/index.ts';
import { runnerCli } from '../../../integrations/server/src/runner/cli.ts';
import { runPlatfolio } from './gateway.ts';

const argv = process.argv.slice(2).filter(argument => argument !== '--');
if (argv[0] === 'plugin') {
  await import('../../../scripts/plugins.ts');
} else {
  const source = (path: string) => readFile(new URL('../../../' + path, import.meta.url), 'utf8');
  const [contract, manifest] = await Promise.all([source('design/openapi.yaml'), source('package.json')]);
  process.exitCode = await runPlatfolio(argv, (JSON.parse(manifest) as { version: string }).version, loadSpec(contract), [runnerCli()]);
}
