import { createHash } from 'node:crypto';

export function compactRailwayName(name: string, maximum: number): string {
  if (name.length <= maximum) return name;
  const suffix = createHash('sha256').update(name).digest('hex').slice(0, 6);
  return name.slice(0, maximum - suffix.length - 1).replace(/-+$/, '') + '-' + suffix;
}

export function namedRailwayHostnames(team: string, app: string, environment: string,
  services: readonly string[], primary: string | undefined) {
  const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  if (![team, app, environment, ...services].every((part) => slug.test(part))) return;
  if (!services.length) return {};
  const prefix = `platfolio-${team}-`;
  const suffixes = services.map((service) => [service, (service === primary ? '' : '-' + service) + '-' + environment] as const);
  const maximum = 63 - prefix.length - Math.max(...suffixes.map(([, suffix]) => suffix.length));
  if (maximum < 9) return;
  const name = compactRailwayName(app, maximum);
  return Object.fromEntries(suffixes.map(([service, suffix]) => [service, prefix + name + suffix + '.up.railway.app']));
}
