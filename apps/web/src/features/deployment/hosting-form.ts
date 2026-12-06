import type { components } from '@platfolio/api-contract/product-types';

type Definition = components['schemas']['AppDeploymentDefinition'];
type Mapping = components['schemas']['ServiceHostingMapping'];
type Input = components['schemas']['HostingInputMapping'];

export const inputOutputs = [
  ['connection_url', 'Connection URL'], ['host', 'Host'], ['port', 'Port'],
] as const;

export function hostingForm(form: FormData, definition: Definition): components['schemas']['HostingMappings'] | undefined {
  const read = (name: string) => String(form.get(name) ?? '');
  const services: Mapping[] = [];
  for (const [index, source] of definition.services.entries()) {
    const runtime = read(index + '-runtime');
    if (runtime !== 'container' && runtime !== 'managed_postgres' && runtime !== 'managed_redis') return;
    const exposure = read(index + '-exposure');
    if (exposure !== 'private' && exposure !== 'https') return;
    const containerPort = Number(read(index + '-port'));
    const inputs: Input[] = [];
    for (const [item, input] of source.inputs.entries()) {
      const field = index + '-input-' + item;
      const choice = read(field);
      if (choice === 'variable' || choice === 'secret') {
        inputs.push({ input, source: choice, name: read(field + '-name').trim() || input });
      } else if (choice) {
        const [service, output] = choice.split(':');
        if (!service || (output !== 'connection_url' && output !== 'host' && output !== 'port')) return;
        inputs.push({ input, source: 'resource', service, output });
      }
    }
    const volumes = source.volumes.flatMap((volume, item) =>
      read(index + '-volume-' + item) === 'new' ? [{ volume, storage: 'new' as const }] : []);
    services.push({ service: source.name, runtime, exposure, ...(containerPort ? { containerPort } : {}), inputs, volumes });
  }
  const connectionId = read('connectionId');
  return { definitionDigest: read('definitionDigest'), ...(connectionId ? { connectionId } : {}), services };
}

export function inputValue(input: Input | undefined) {
  return input?.source === 'resource' ? input.service + ':' + input.output : input?.source ?? '';
}
