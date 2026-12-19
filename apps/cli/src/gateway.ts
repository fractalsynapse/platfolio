import { runCli } from './index.ts';
import { repositoryCli, repositoryCommandIds } from './repository.ts';
import type { CliContribution } from '../../../packages/contracts/src/cli.ts';
import type { SpecDocument } from '../../../packages/api-contract/src/index.ts';

export function runPlatfolio(argv: string[], version: string, spec: SpecDocument, integrations: readonly CliContribution[]) {
  const approved = new Map<string, readonly string[]>([['@platfolio/cli', repositoryCommandIds]]);
  for (const value of Object.values(spec['x-design']?.runtimeContributions?.cli ?? {})) {
    const entry = value as { package: string; commands: string[] };
    approved.set(entry.package, entry.commands);
  }
  return runCli(argv, { version, approved, contributions: [repositoryCli(), ...integrations] });
}
