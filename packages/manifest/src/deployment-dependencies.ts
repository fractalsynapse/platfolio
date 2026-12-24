import { appDependencies, type AppDependency } from '../../contracts/src/deployment-dependency.ts';
import { parseComposeYaml } from './compose-yaml.ts';

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function composeDependencies(compose: string): AppDependency[] {
  const root = record(parseComposeYaml(compose));
  const hosting = record(root['x-platfolio']);
  const services = record(root.services);
  const dependencies = appDependencies.parse(hosting.dependencies === undefined ? [] : hosting.dependencies);
  const companions = new Set(dependencies.flatMap(dependency => dependency.bundledService ? [dependency.bundledService] : []));
  for (const { inputs, bundledService } of dependencies) {
    if (bundledService && !Object.hasOwn(services, bundledService)) throw new Error('The bundled service is absent from Compose.');
    for (const { service, input } of inputs) {
      const env = record(services[service]).environment;
      const placeholder = '${' + input + '}';
      const choices = Array.isArray(env) ? env.filter(value => typeof value === 'string' &&
        (value === input || value.startsWith(input + '='))) : [];
      const declared = Array.isArray(env) ? choices.length === 1 &&
        (choices[0] === input || choices[0] === input + '=' + placeholder) :
        Object.hasOwn(record(env), input) && (record(env)[input] === null || record(env)[input] === placeholder);
      if (companions.has(service) || !declared) {
        throw new Error('A dependency input must be an unset, declared runtime input on an application service.');
      }
    }
  }
  return dependencies;
}
