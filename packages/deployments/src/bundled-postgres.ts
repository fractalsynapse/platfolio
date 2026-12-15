import { BundledPostgresSchema } from '@platfolio/contracts';
import type { inspectComposeSource, Manifest } from '@platfolio/manifest';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';

type Mapping = AppEnvironmentDraft['mappings']['services'][number];
type Inspection = ReturnType<typeof inspectComposeSource>;
type Services = Manifest['spec']['services'];
const officialPostgres = /^(?:(?:docker\.io|index\.docker\.io|registry-1\.docker\.io)\/)?(?:library\/)?postgres(?=[:@]|$)/;
const inputReference = /^(?:\$[A-Za-z_]\w*|\$\{[A-Za-z_]\w*(?::?\?[^}]*)?\})$/;

export function connectBundledPostgres(services: Services, mappings: Map<string, Mapping>, inspection: Inspection) {
  const postgres = new Set(inspection.services.flatMap(({ name, source, image, containerPorts }) => {
    const mapping = mappings.get(name);
    const service = services[name];
    return source === 'image' && image && officialPostgres.test(image) &&
      (!containerPorts.length || containerPorts.length === 1 && containerPorts[0] === 5432) &&
      mapping?.runtime === 'container' && !mapping.placement && mapping.exposure === 'private' &&
      (!mapping.imageSource || mapping.imageSource.kind === 'compose_image') &&
      service && !service.start && service.replicas === 1 &&
      service.secrets.some(({ name: input, source: custody }) => input === 'POSTGRES_PASSWORD' &&
        (custody === 'customer-held' || custody === 'preserve')) ? [name] : [];
  }));
  for (const [name, service] of Object.entries(services)) {
    const input = service.env.DATABASE_URL;
    if (input === undefined || input !== '' && !inputReference.test(input) ||
        mappings.get(name)?.inputs.some(({ input: configured }) => configured === 'DATABASE_URL') ||
        service.secrets.some(({ name: secret }) => secret === 'DATABASE_URL') ||
        service.references.some(({ variable }) => variable === 'DATABASE_URL')) continue;
    const candidates = inspection.dependencies.filter(({ service: consumer, dependency, required, condition }) =>
      consumer === name && dependency !== name && required &&
      (condition === 'service_started' || condition === 'service_healthy') && postgres.has(dependency));
    if (candidates.length !== 1) continue;
    const source = candidates[0]!.dependency;
    const settings = services[source]!.env;
    const username = settings.POSTGRES_USER ?? 'postgres';
    const connection = BundledPostgresSchema.safeParse({ service: source, username, database: settings.POSTGRES_DB ?? username });
    if (!connection.success) continue;
    service.bundledPostgres = connection.data;
    delete service.env.DATABASE_URL;
  }
}
