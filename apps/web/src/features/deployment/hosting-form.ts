import type { components } from '@platfolio/api-contract/product-types';

type Definition = components['schemas']['AppDeploymentDefinition'];
type Mappings = components['schemas']['HostingMappings'];
type Mapping = components['schemas']['ServiceHostingMapping'];
type Input = components['schemas']['HostingInputMapping'];

export const inputOutputs = [
  ['connection_url', 'Connection URL'], ['host', 'Host'], ['port', 'Port'],
  ['database', 'Database name'], ['username', 'Database username'], ['password', 'Database password'],
] as const;
export const developmentSettings = [['extra_hosts', 'Local host gateway alias'], ['memswap_limit', 'Local swap limit'],
  ['tmpfs', 'Local temporary mount'], ['develop', 'Development watch settings'], ['working_dir', 'Local working directory']] as const;

export function hostingForm(form: FormData, definition: Definition, current: Mappings): Mappings | undefined {
  const read = (name: string) => String(form.get(name) ?? '');
  const dependencies: NonNullable<Mappings['dependencies']> = [];
  for (const { id, modes } of definition.dependencies ?? []) {
    const value = read('dependency-' + id);
    if (!value) continue;
    const [mode, serviceRequestId, extra] = value.split(':');
    if (extra !== undefined) return;
    if (mode === 'shared' && modes.includes(mode) && serviceRequestId) {
      dependencies.push({ id, mode, serviceRequestId });
    } else if ((mode === 'managed' || mode === 'bundled') && modes.includes(mode) && serviceRequestId === undefined) {
      dependencies.push({ id, mode });
    } else return;
  }
  const services: Mapping[] = [];
  for (const [index, source] of definition.services.entries()) {
    const runtime = read(index + '-runtime');
    if (runtime === 'omit' || runtime.startsWith('pre-deploy:')) {
      const placement = runtime === 'omit' ? { kind: 'omit' as const }
        : { kind: 'pre_deploy' as const, consumerService: runtime.slice('pre-deploy:'.length) };
      services.push({ service: source.name, runtime: 'container', exposure: 'private', placement, inputs: [], volumes: [] });
      continue;
    }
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
        const [service, requestedOutput] = choice.split(':');
        const output = inputOutputs.find(([name]) => name === requestedOutput)?.[0];
        if (!service || !output) return;
        inputs.push({ input, source: 'resource', service, output });
      }
    }
    if (runtime === 'container' && definition.sourceKind !== 'acquisition') {
      const names = form.getAll(index + '-extra-input');
      const kinds = form.getAll(index + '-extra-kind');
      for (const [position, value] of names.entries()) {
        const input = String(value).trim();
        const kind = kinds[position];
        if (!input) continue;
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(input) || (kind !== 'variable' && kind !== 'secret')) return;
        inputs.push({ input, source: kind, name: input });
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
    const omitDevelopmentSettings = developmentSettings.flatMap(([name]) => form.has(index + '-omit-' + name) ? [name] : []);
    const imageSource = read(index + '-imageSource');
    const buildTarget = read(index + '-buildTarget').trim();
    services.push({ service: source.name, runtime, exposure, ...(containerPort ? { containerPort } : {}),
      ...(runtime === 'container' && (imageSource === 'build' || imageSource === 'compose_image' || imageSource === 'publisher_release')
        ? { imageSource: { kind: imageSource } } : {}),
      ...(runtime === 'container' && imageSource === 'build' && buildTarget ? { buildTarget } : {}),
      ...(runtime === 'container' && form.has(index + '-useImageStartup') ? { useImageStartup: true } : {}),
      ...(healthPath ? { healthPath } : {}),
      ...(omitDevelopmentSettings.length ? { omitDevelopmentSettings } : {}),
      ...(form.has(index + '-sharedIdentity') ? { sharedIdentity: true } : {}), inputs, volumes });
  }
  const connectionId = read('connectionId');
  return { definitionDigest: read('definitionDigest'), ...(connectionId ? { connectionId } : {}),
    ...(dependencies.length ? { dependencies } : {}), services };
}

export function inputValue(input: Input | undefined) {
  return input?.source === 'resource' ? input.service + ':' + input.output : input?.source ?? '';
}
