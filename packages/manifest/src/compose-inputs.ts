import { looksLikeCredential } from './validate.ts';

const inputName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const unresolvedReference = /^(?:\$([A-Za-z_][A-Za-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?\?[^}]*)?\})$/;
export type MissingComposeInput = { name: string; reference?: string };

export const optionalSecretReference = (name: string, value: unknown) => looksLikeCredential(name) && value === '${' + name + ':-}';

export function environmentEntries(value: unknown): [string, unknown][] {
  if (value && typeof value === 'object' && !Array.isArray(value)) return Object.entries(value);
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): [string, unknown][] => {
    if (typeof entry !== 'string') return [];
    const equals = entry.indexOf('=');
    return equals < 0 ? [[entry, undefined]] : [[entry.slice(0, equals), entry.slice(equals + 1)]];
  });
}

export function missingComposeInputs(entries: readonly [string, unknown][]): MissingComposeInput[] {
  const inputs: MissingComposeInput[] = [];
  for (const [name, value] of new Map(entries)) {
    if (!inputName.test(name)) continue;
    const reference = typeof value === 'string' ? unresolvedReference.exec(value) : undefined;
    const variable = reference?.[1] ?? reference?.[2];
    if (variable) inputs.push({ name, reference: variable });
    else if (value == null || value === '' && looksLikeCredential(name) || optionalSecretReference(name, value)) inputs.push({ name });
  }
  return inputs;
}
