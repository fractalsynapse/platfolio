import { createHash } from 'node:crypto';

export function templateReference(service: string, variable: string) {
  return '${{' + service + '.' + variable + '}}';
}

export interface TemplateVariable { defaultValue: string; description?: string; isOptional?: boolean }

export function templateVariables(values: Record<string, string>) {
  return Object.fromEntries(Object.entries(values).map(([name, defaultValue]) => [name, { defaultValue }]));
}

// Railway’s template config addresses services and mounts by UUID. Keep those IDs stable across renders.
export function templateResourceId(name: string) {
  const hex = createHash('sha256').update('platfolio-railway-template:' + name).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), '4' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

export function railwayTemplateService(name: string, image: string, values: Record<string, TemplateVariable>, options: {
  readonly start?: string | undefined;
  readonly port?: number;
  readonly health?: string | undefined;
  readonly volume?: string | undefined;
} = {}) {
  if (!/@sha256:[a-f0-9]{64}$/.test(image)) throw new Error('Installer images must be pinned by digest');
  const { start, port, health, volume } = options;
  return {
    name, source: { image }, variables: values,
    ...(start || health ? { deploy: { numReplicas: 1,
      ...(start ? { startCommand: start } : {}),
      ...(health ? { healthcheckPath: health, healthcheckTimeout: 240 } : {}),
    } } : {}),
    ...(port ? { networking: { serviceDomains: { '<hasDomain>': { port } } } } : {}),
    ...(volume ? { volumeMounts: { [templateResourceId(name + '-data')]: { mountPath: volume } } } : {}),
  };
}

