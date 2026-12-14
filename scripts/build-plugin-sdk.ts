import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

const sdk = 'packages/plugin-sdk';
await build({
  entryPoints: [sdk + '/src/index.ts'], outfile: sdk + '/dist/index.js',
  bundle: true, platform: 'node', format: 'esm', target: 'node22',
});
execFileSync('pnpm', ['exec', 'tsc', '--declaration', '--emitDeclarationOnly', '--allowImportingTsExtensions',
  '--module', 'nodenext', '--target', 'ES2023', '--rootDir', '.', '--outDir', sdk + '/dist/types',
  '--skipLibCheck', '--strict', sdk + '/src/index.ts'], { stdio: 'inherit' });
