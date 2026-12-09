import { parse } from 'yaml';

export function parseComposeYaml(text: string): unknown {
  // Docker Compose resolves YAML merge keys before interpreting service fields.
  return parse(text, { uniqueKeys: true, merge: true });
}
