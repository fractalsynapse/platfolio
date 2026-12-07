import type { components } from './generated/product.d.ts';

const prefix = 'Managed database · ';
const kinds = { postgres: 'PostgreSQL', redis: 'Redis', mysql: 'MySQL' };

export function databaseObservationReference(name: string, kind: keyof typeof kinds) {
  return prefix + kinds[kind] + ' · ' + name;
}

export function databaseObservationLabel(observation: components['schemas']['Observation']) {
  if (observation.source === 'provider' && observation.reference?.startsWith(prefix)) return observation.reference.slice(prefix.length);
}
