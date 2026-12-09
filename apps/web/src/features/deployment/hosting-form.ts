import type { components } from '@platfolio/api-contract/product-types';

type Definition = components['schemas']['AppDeploymentDefinition'];
type Mappings = components['schemas']['HostingMappings'];
type Mapping = components['schemas']['ServiceHostingMapping'];
type Input = components['schemas']['HostingInputMapping'];

export const inputOutputs = [
  ['connection_url', 'Connection URL'], ['host', 'Host'], ['port', 'Port'],
] as const;

export function hostingForm(form: FormData, definition: Definition, current: Mappings): Mappings | undefined {
  const read = (name: string) => String(form.get(name) ?? '');
  const services: Mapping[] = [];
  for (const [index, source] of definition.services.entries()) {
    const runtime = read(index + '-runtime');
    if (runtime !== 'container' && runtime !== 'managed_postgres' && runtime !== 'managed_redis') return;
    const exposure = read(index + '-exposure');
    if (exposure !== 'private' && exposure !== 'https') return;
    const containerPort = Number(read(index + '-port'));
    const healthPath = runtime === 'container' && exposure === 'https' && containerPort ? read(index + '-healthPath').trim() : '';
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
    const saved = current.services.find(({ service }) => service === source.name);
    const volumes: Mapping['volumes'] = [];
    for (const [item, volume] of source.volumes.entries()) {
      const storage = read(index + '-volume-' + item);
      const entry = saved?.volumes.find((value) => value.volume === volume);
      if (storage === 'new') volumes.push({ volume, storage });
      else if (storage === 'existing' && entry?.storage === 'existing') volumes.push(entry);
      else if (storage.startsWith('disk:')) volumes.push({ volume, storage: 'existing', resourceId: storage.slice(5) });
      else if (storage !== '' || entry?.storage === 'existing') return;
    }
    services.push({ service: source.name, runtime, exposure, ...(containerPort ? { containerPort } : {}),
      ...(healthPath ? { healthPath } : {}),
      ...(form.has(index + '-sharedIdentity') ? { sharedIdentity: true } : {}), inputs, volumes });
  }
  const connectionId = read('connectionId');
  return { definitionDigest: read('definitionDigest'), ...(connectionId ? { connectionId } : {}), services };
}

export function inputValue(input: Input | undefined) {
  return input?.source === 'resource' ? input.service + ':' + input.output : input?.source ?? '';
}
