import type { ComposeIssue } from './compose.ts';

/** Read a single literal Compose fallback without resolving any host variables. */
export function literalComposeDefault(value: string): string | undefined {
  return /^\$\{[a-zA-Z_][a-zA-Z0-9_]*:?-([^}$]+)\}$/.exec(value)?.[1];
}

function resourceDefault(value: unknown): unknown {
  return typeof value === 'string' ? (literalComposeDefault(value) ?? value) : value;
}

function cpuLimitOf(value: unknown, path: string, issues: ComposeIssue[]): number | undefined {
  if (value === undefined) return;
  const input = resourceDefault(value);
  const limit = typeof input === 'string' || typeof input === 'number' ? Number(input) : NaN;
  if (Number.isFinite(limit) && limit > 0) return limit;
  issues.push({ path, code: 'compose-cpu-unreadable', message: 'Use a positive CPU limit or provide a numeric Compose default.' });
}

/** Compose memory forms (`512m`, `1g`, bytes) to MB; anything unparseable is refused rather than guessed. */
function memoryMBOf(input: unknown, path: string, issues: ComposeIssue[]): number | undefined {
  if (input === undefined) return;
  const value = resourceDefault(input);
  const m = typeof value === 'string' ? /^(\d+(?:\.\d+)?)\s*([bkmg]?)b?$/i.exec(value.trim()) : null;
  const n = typeof value === 'number' ? value : m ? Number(m[1]) : NaN;
  const unit = (m?.[2] ?? 'b').toLowerCase();
  const factor: Record<string, number> = { b: 1 / 1_048_576, k: 1 / 1024, m: 1, g: 1024 };
  const megabytes = Math.round(n * (factor[unit] ?? 1));
  if (!Number.isSafeInteger(megabytes) || n <= 0) {
    issues.push({ path, code: 'compose-memory-unreadable', message: 'Use a positive Compose memory limit such as "512m" or bytes.' });
    return;
  }
  return Math.max(1, megabytes);
}

export function composeResourceLimits(name: string, service: Record<string, unknown>,
  limits: Record<string, unknown> | undefined, issues: ComposeIssue[]) {
  const directMemory = memoryMBOf(service.mem_limit, `services.${name}.mem_limit`, issues);
  const deployMemory = memoryMBOf(limits?.memory, `services.${name}.deploy.resources.limits.memory`, issues);
  if (directMemory && deployMemory && directMemory !== deployMemory) {
    issues.push({ path: `services.${name}.mem_limit`, code: 'compose-memory-conflict', message: 'Set the same memory limit in both Compose fields.' });
  }
  const memoryMB = deployMemory ?? directMemory;
  const directCpu = cpuLimitOf(service.cpus, `services.${name}.cpus`, issues);
  const deployCpu = cpuLimitOf(limits?.cpus, `services.${name}.deploy.resources.limits.cpus`, issues);
  if (directCpu && deployCpu && directCpu !== deployCpu) {
    issues.push({ path: `services.${name}.cpus`, code: 'compose-cpu-conflict', message: 'Set the same CPU limit in both Compose fields.' });
  }
  const cpu = deployCpu ?? directCpu;
  if (limits || cpu || memoryMB) return { cpu: cpu ?? 1, ...(memoryMB ? { memoryMB } : {}) };
}
