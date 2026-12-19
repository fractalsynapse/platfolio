export type CliExit = 0 | 1 | 2 | 3 | 4;
export type CliResult = {
  code: string;
  exit: CliExit;
  value?: unknown;
  firstBlocker?: { message: string; remediation?: string; reviewUrl?: string };
};
export type CliCommand = {
  id: string;
  summary: string;
  usage?: string;
  run(args: string[], output: (result: CliResult) => void): Promise<CliResult | undefined>;
};
export type CliContribution = { package: string; commands: readonly CliCommand[]; dispose?: () => void | Promise<void> };
