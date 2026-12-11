import { stringify } from 'yaml';
import { parseComposeYaml } from './compose-yaml.ts';
import type { ComposeIssue } from './compose.ts';

type Choice = { target: string } & ({ action: 'omit' } | { action: 'named_volume'; volume: string });
type ServiceChoices = { service: string; bindMounts?: Choice[] | undefined };
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const volumeName = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const mountTarget = /^(?:\/[A-Za-z0-9_.-]+)+$/;

function bindTarget(item: unknown) {
  if (typeof item === 'string') {
    const [host, target] = item.split(':');
    return host && /^[./~]/.test(host) ? target : undefined;
  }
  if (object(item) && item.type === 'bind' && typeof item.target === 'string') return item.target;
}

/** Apply only reviewed replacements of local bind mounts. Preserve the source document and all other mounts. */
export function composeHostMounts(text: string, mappings: readonly ServiceChoices[]) {
  const issues: ComposeIssue[] = [];
  if (mappings.every(({ bindMounts }) => !bindMounts?.length)) return { text, issues };
  const root = parseComposeYaml(text);
  if (!object(root) || !object(root.services)) return { text, issues };
  const volumes = object(root.volumes) ? { ...root.volumes } : {};
  const services = { ...root.services };
  for (const { service, bindMounts } of mappings) {
    if (!bindMounts?.length) continue;
    const field = 'services.' + service + '.bindMounts';
    const value = services[service];
    const choices = new Map(bindMounts.map((entry) => [entry.target, entry]));
    const original = object(value) && Array.isArray(value.volumes) ? value.volumes as unknown[] : [];
    const unique = original.map(bindTarget);
    if (choices.size !== bindMounts.length || bindMounts.some(({ target }) =>
      !mountTarget.test(target) || target.split('/').some((part) => part === '.' || part === '..') ||
        unique.filter((candidate) => candidate === target).length !== 1)) {
      issues.push({ path: field, code: 'compose-unsupported', message: 'Select each existing local bind target once.' });
      continue;
    }
    const updated: unknown[] = [];
    for (const item of original) {
      const choice = choices.get(bindTarget(item) ?? '');
      if (!choice) updated.push(item);
      else if (choice.action === 'named_volume') {
        const existing = volumes[choice.volume];
        if (!volumeName.test(choice.volume) || existing !== undefined && existing !== null &&
            (!object(existing) || Object.keys(existing).length > 0)) {
          issues.push({ path: field, code: 'compose-unsupported', message: 'Use a fresh name or a simple declared named volume.' });
        } else {
          volumes[choice.volume] = {};
          updated.push({ type: 'volume', source: choice.volume, target: choice.target });
        }
      }
    }
    if (object(value)) services[service] = { ...value, volumes: updated };
  }
  return { text: stringify({ ...root, services, ...(Object.keys(volumes).length ? { volumes } : {}) }), issues };
}
