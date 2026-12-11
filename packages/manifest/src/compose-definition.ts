import { posix } from 'node:path';
import { stringify } from 'yaml';
import { parseComposeYaml } from './compose-yaml.ts';
import type { ComposeIssue } from './compose.ts';

type Table = Record<string, unknown>;
const table = (value: unknown): value is Table => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const overrides = new Set(['command', 'entrypoint', 'healthcheck.test']);

function merge(base: Table, overlay: Table, path: string, issues: ComposeIssue[]): Table {
  const result = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    const field = path ? path + '.' + key : key;
    if (['__proto__', 'prototype', 'constructor'].includes(key)) {
      issues.push({ path: field, code: 'compose-unsupported', message: 'Use a supported Compose field name.' });
      continue;
    }
    const prior = result[key];
    if (overrides.has(field.split('.').slice(2).join('.')) || prior === undefined) result[key] = value;
    else if (table(prior) && table(value)) result[key] = merge(prior, value, field, issues);
    else if (Array.isArray(prior) && Array.isArray(value) && field.endsWith('.profiles')) {
      result[key] = [...new Set([...prior, ...value])];
    } else if (Array.isArray(prior) || Array.isArray(value) || table(prior) || table(value)) {
      issues.push({ path: field, code: 'compose-unsupported', message: 'Use a single definition for this setting when combining Compose files.' });
    } else result[key] = value;
  }
  return result;
}

function localPath(base: string, relative: unknown) {
  if (typeof relative !== 'string' || !relative || /[\\:$~]/.test(relative) || relative.startsWith('/')) return;
  const resolved = posix.normalize(posix.join(base, relative));
  if (resolved !== '..' && !resolved.startsWith('../')) return resolved;
}

/** Resolve the supported Compose merge subset while retaining the original documents separately. */
export function composeDefinition(documents: readonly string[], filename: string, profiles: readonly string[], fromRepository: boolean) {
  const issues: ComposeIssue[] = [];
  let effective: Table = {};
  for (const [index, text] of documents.entries()) {
    if (/(?:^|\s)!(?:reset|override)\s/.test(text)) {
      issues.push({ path: `file[${index}]`, code: 'compose-unsupported', message: 'This import does not support Compose reset or override tags.' });
      continue;
    }
    let parsed: unknown;
    try { parsed = parseComposeYaml(text); } catch { parsed = undefined; }
    if (!table(parsed)) {
      issues.push({ path: `file[${index}]`, code: 'compose-shape', message: 'Choose a valid Compose document.' });
      continue;
    }
    if (parsed.include || Object.values(table(parsed.services) ? parsed.services : {}).some((item) => table(item) && item.extends)) {
      issues.push({ path: `file[${index}]`, code: 'compose-unsupported', message: 'Select explicit Compose files with all required services and without external includes or extends.' });
      continue;
    }
    effective = merge(effective, parsed, '', issues);
  }
  const services = table(effective.services) ? effective.services : {};
  const availableProfiles = new Set<string>();
  const active: Table = {};
  for (const [name, item] of Object.entries(services)) {
    if (!table(item)) {
      issues.push({ path: 'services.' + name, code: 'compose-shape', message: 'Choose a valid Compose service definition.' });
      continue;
    }
    if (item.profiles !== undefined && (!Array.isArray(item.profiles) ||
        item.profiles.some((profile) => typeof profile !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(profile)))) {
      issues.push({ path: 'services.' + name + '.profiles', code: 'compose-unsupported', message: 'Use valid Compose profile names.' });
      continue;
    }
    const declared = Array.isArray(item.profiles) ? item.profiles.filter((p): p is string => typeof p === 'string') : [];
    for (const profile of declared) availableProfiles.add(profile);
    if (declared.length && !declared.some((profile) => profiles.includes(profile))) continue;
    if (item.build && fromRepository) {
      const build = table(item.build) ? item.build : { context: item.build };
      const context = localPath(posix.dirname(filename), build.context ?? '.');
      if (!context || build.additional_contexts || build.dockerfile_inline ||
        build.dockerfile && !localPath(context, build.dockerfile)) {
        issues.push({ path: `services.${name}.build`, code: 'compose-unsupported', message: 'Choose a build context and Dockerfile inside the tagged repository.' });
      }
    }
    const { profiles: _profiles, ...runtime } = item;
    active[name] = runtime;
  }
  if (profiles.some((profile) => !availableProfiles.has(profile))) {
    issues.push({ path: 'profiles', code: 'compose-unsupported', message: 'Choose a profile declared by these Compose files.' });
  }
  return { text: stringify({ ...effective, services: active }), availableProfiles: [...availableProfiles].sort(), issues };
}
