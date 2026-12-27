import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { readinessPathSchema } from '../../contracts/src/app-environment.ts';
import { ManifestSchema, PublishedManifestSchema, type Manifest } from './schema.ts';
import { composeVolumeMounts, mergeVolumes } from './compose-volumes.ts';
import { looksLikeCredential } from './validate.ts';
import { parseComposeYaml } from './compose-yaml.ts';
import { environmentEntries, missingComposeInputs, optionalSecretReference, type MissingComposeInput } from './compose-inputs.ts';
import { composeResourceLimits, literalComposeDefault } from './compose-resources.ts';

export { literalComposeDefault } from './compose-resources.ts';

export { mergeVolumes };

/**
 * Compose as an input adapter (D29, [13](../../../design/reference/13-compose-first-and-execution.md)).
 *
 * A hosted platform is authored as a Compose document plus an `x-platfolio` block. This module reads that
 * document and lands it on the intermediate model the validators, renderers and `buildPlan` already
 * consume, so nothing downstream learns about the change of format.
 *
 * The deliberate constraint is that we accept a documented subset and REFUSE the rest by name. Compose is
 * permissive; a hosting control plane that quietly drops a field produces a system that differs from the
 * file the tenant read, which is the failure mode this whole project keeps paying for. Generous in, strict
 * in what maps, and the report says which.
 */

/** Field-level problems. Same shape as the manifest validator's issues, on purpose. */
export interface ComposeIssue { path: string; code: string; message: string }

export interface ParsedCompose { manifest?: Manifest; issues: ComposeIssue[] }

/**
 * How a first-party image gets its digest (D54).
 *
 * A service with `build:` is compiled by the platform's own pipeline, and for those the committed document
 * need not carry the digest. A digest in source control is a fact about a registry that can go stale -- which
 * is what #84 and two stale pins were about, and what forced every fork to inherit CI that writes files back
 * into itself (#217). Instead the builder reports the artifact and this resolver hands it to the parse.
 *
 * A service without `build:` is third-party (Keycloak, nginx): nobody in the tenant's pipeline compiles it, so
 * there is nothing to report and the document must pin the digest. That asymmetry is the whole rule, and why
 * the resolver is keyed by service name and returns either a full `image@digest` or nothing.
 */
const record = z.record(z.string(), z.unknown());
const deploymentService = z.object({
  hosting: record.optional(),
  compose: record.optional(),
  unset: z.array(z.string().min(1)).optional(),
  artifact: z.string().min(1).optional(),
}).strict();
const deploymentSettings = z.object({
  omitServices: z.array(z.string().min(1)).optional(),
  services: z.record(z.string(), deploymentService).optional(),
}).strict();
const deploymentConfiguration = z.object({
  platform: record,
  ...deploymentSettings.shape,
  profiles: z.record(z.string(), deploymentSettings).optional(),
  developmentOnlyServices: z.array(z.string().min(1)).optional(),
}).strict();

export function parseComposeDeploymentConfiguration(text: string, profiles: readonly string[] = []) {
  const configuration = deploymentConfiguration.parse(parseYaml(text, { uniqueKeys: true }));
  if (!profiles.length) return configuration;
  const omitted = new Set(configuration.omitServices);
  const services = { ...configuration.services };
  for (const profile of profiles) {
    const settings = configuration.profiles?.[profile];
    if (!settings) throw new Error('Unknown hosting profile ' + profile);
    for (const name of settings.omitServices ?? []) omitted.add(name);
    for (const [name, value] of Object.entries(settings.services ?? {})) {
      const previous = services[name];
      services[name] = {
        ...previous, ...value,
        hosting: { ...previous?.hosting, ...value.hosting },
        compose: { ...previous?.compose, ...value.compose },
      };
    }
  }
  for (const name of omitted) delete services[name];
  return { ...configuration, services, omitServices: [...omitted] };
}

export interface ComposeOptions {
  /** A portable marketplace recipe uses the approved Git tag as its version. */
  publishedRecipe?: boolean;
  resolveArtifact?: (service: string) => string | undefined;
  /** Resolve third-party images that were previously verified in the spoke registry. */
  resolvePreparedImage?: (service: string) => string | undefined;
  /** Hosted settings provided independently of the project's Compose files. */
  configuration?: z.infer<typeof deploymentConfiguration>;
}

/** Compose service keys we map. Anything absent from both lists is reported as unknown, not ignored. */
const SERVICE_ACCEPTED = ['image', 'build', 'command', 'entrypoint', 'working_dir', 'environment', 'expose', 'ports', 'healthcheck', 'volumes', 'depends_on', 'deploy', 'labels', 'networks', 'restart', 'cpus', 'mem_limit', 'pull_policy'];

/** Refused with a reason: they cannot be honoured on the hosting provider, or they breach an invariant. */
const REFUSED: Record<string, string> = {
  env_file: 'values arrive from a file at run time; platfolio models a secret as a name with a declared source and never reads values (D29). Declare names under x-platfolio.secrets instead.',
  secrets: 'top-level Compose secrets are file-mounted content platfolio cannot hold. Declare secret names under x-platfolio.secrets.',
  configs: 'same reason as secrets: content platfolio must not store.',
  privileged: 'cannot be granted on a shared hosting platform.',
  cap_add: 'kernel capabilities are not controllable per tenant on the provider.',
  cap_drop: 'kernel capabilities are not controllable per tenant on the provider.',
  security_opt: 'not expressible on the provider.',
  network_mode: 'host/container networking has no provider equivalent; use the service network.',
  pid: 'not expressible on the provider.',
  ipc: 'not expressible on the provider.',
  devices: 'no device access on the provider.',
  device_requests: 'no device access on the provider (GPU workloads are out of scope).',
  runtime: 'no custom OCI runtime on the provider.',
  ulimits: 'not settable through the provider API surface we drive.',
  sysctls: 'not settable through the provider API surface we drive.',
  tmpfs: 'ephemeral mounts are not persistent storage; declare a volume or expect the filesystem to be writable.',
  extends: 'inherited definitions make the hosted shape unreadable; merge explicitly with -f overlays.',
  include: 'Supply a single Compose document with all required services before deployment.',
};

const MANAGED_KINDS: Record<string, 'postgres' | 'redis'> = { postgres: 'postgres', redis: 'redis' };

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const asArr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const asNum = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);

/** `registry/repo:tag@sha256:<hex>` -> { image, digest }. */
function splitImage(value: string): { image: string; digest?: string } {
  const at = value.indexOf('@');
  if (at < 0) return { image: value };
  return { image: value.slice(0, at), digest: value.slice(at + 1) };
}

/** `/healthz` out of `["CMD","curl","-fsS","http://127.0.0.1:8080/healthz"]`. */
function healthPathOf(healthcheck: unknown): string | undefined {
  if (!isRec(healthcheck)) return undefined;
  const test = healthcheck.test;
  const candidates = Array.isArray(test) ? test.map(String) : [String(test ?? '')];
  for (const token of candidates) {
    const m = /https?:\/\/[^/]+(\/[^"'\s]*)/.exec(token);
    if (m?.[1]) return m[1];
  }
  return undefined;
}

/** TCP targets eligible for the provider's HTTP routing and health checks. */
function hostingTcpPorts(svc: Rec): number[] {
  const values = [...asArr(svc.ports), ...asArr(svc.expose)].flatMap((entry) => {
    const [value, protocol = 'tcp'] = isRec(entry)
      ? [entry.container_port ?? entry.target, entry.protocol]
      : (String(entry).split(':').at(-1) ?? '').split('/');
    if (protocol !== 'tcp') return [];
    const port = asNum(value);
    return port !== undefined && Number.isInteger(port) && port >= 1 && port <= 65535 ? [port] : [];
  });
  return [...new Set(values)];
}

function scanService(name: string, svc: Rec, issues: ComposeIssue[]): void {
  const base = `services.${name}`;
  for (const key of Object.keys(svc)) {
    if (key.startsWith('x-')) continue;
    if (REFUSED[key]) { issues.push({ path: `${base}.${key}`, code: 'compose-unsupported', message: REFUSED[key] }); continue; }
    if (!SERVICE_ACCEPTED.includes(key)) { issues.push({ path: `${base}.${key}`, code: 'compose-unknown-field', message: `Compose field "${key}" is not in the supported subset, so it would be dropped; refusing instead` }); }
  }
  const deploy = isRec(svc.deploy) ? svc.deploy : {};
  const resources = isRec(deploy.resources) ? deploy.resources : {};
  const reservations = isRec(resources.reservations) ? resources.reservations : {};
  if (asArr(reservations.devices).length) issues.push({ path: `${base}.deploy.resources.reservations.devices`,
    code: 'compose-unsupported', message: 'This host cannot reserve devices or GPUs. Choose a host that supports this service.' });
}

function readComposeModel(texts: string | string[]) {
  const issues: ComposeIssue[] = [];
  const list = Array.isArray(texts) ? texts : [texts];
  const docs: Rec[] = [];
  for (const [index, text] of list.entries()) {
    let doc: unknown;
    try {
      doc = parseComposeYaml(text);
    } catch (error) {
      issues.push({ path: `file[${String(index)}]`, code: 'compose-yaml', message: (error as Error).message });
      continue;
    }
    if (!isRec(doc)) { issues.push({ path: `file[${String(index)}]`, code: 'compose-shape', message: 'a Compose document must be a mapping' }); continue; }
    docs.push(doc);
  }
  if (issues.length) return { issues };

  const merged: Rec = Object.create(null);
  const services: Record<string, Rec> = Object.create(null);
  for (const doc of docs) {
    const docServices = isRec(doc.services) ? doc.services : {};
    for (const [name, svc] of Object.entries(docServices)) {
      if (!isRec(svc)) { issues.push({ path: `services.${name}`, code: 'compose-shape', message: 'a service definition must be a mapping' }); continue; }
      const prior = services[name] ?? {};
      const next: Rec = { ...prior, ...svc };
      // `!reset` is Compose's own way to remove an inherited key (the prod overlay uses it to drop a dev
      // build:). The YAML library surfaces it as an unresolved tag string, so the merge -- which is ours,
      // so the file set stays explicit -- has to interpret it rather than keep the sentinel as a value.
      for (const key of Object.keys(next)) if (next[key] === '!reset null') delete next[key];
      services[name] = next;
    }
    for (const [k, v] of Object.entries(doc)) if (k !== 'services') merged[k] = v;
  }

  if (docs.some((doc) => Object.hasOwn(doc, 'include') && !(Array.isArray(doc.include) && doc.include.length === 0))) {
    issues.push({ path: 'include', code: 'compose-unsupported', message: REFUSED.include! });
  }

  return { issues, merged, services };
}

type DetectedComposeService = {
  name: string;
  source: 'image' | 'build' | 'unresolved';
  image?: string;
  pullPolicy?: string;
  containerPorts: number[];
  volumes: string[];
  inputs: string[];
};

const composeName = /^[a-zA-Z0-9_.-]{1,128}$/;
const imageReference = /^[a-zA-Z0-9][a-zA-Z0-9._/:\-]*(?:@sha256:[a-f0-9]{64})?$/;
const names = (items: string[], valid: RegExp) => [...new Set(items.filter((item) => valid.test(item)))].sort();

function dependencyEntries(dependencies: unknown): [string, unknown][] {
  if (Array.isArray(dependencies)) return dependencies.map((name) => [String(name), undefined]);
  return isRec(dependencies) ? Object.entries(dependencies) : [];
}

/** Project the source model for app setup before release artifacts or hosting mappings exist. */
export function inspectComposeSource(texts: string | string[]) {
  const model = readComposeModel(texts);
  const issues = model.issues.map((issue) => issue.code === 'compose-yaml'
    ? { ...issue, message: 'Fix the YAML syntax before inspecting this file.' } : issue);
  const services: DetectedComposeService[] = [];
  const missingInputs = new Map<string, readonly MissingComposeInput[]>();
  for (const [name, svc] of Object.entries(model.services ?? {})) {
    if (!composeName.test(name)) {
      issues.push({ path: 'services', code: 'compose-service-name', message: 'A service name has unsupported characters.' });
      continue;
    }
    scanService(name, svc, issues);
    const image = typeof svc.image === 'string' && svc.image.length <= 512 && imageReference.test(svc.image) ? svc.image : undefined;
    const source = svc.build !== undefined && svc.build !== null ? 'build' : image ? 'image' : 'unresolved';
    const environment = environmentEntries(svc.environment);
    missingInputs.set(name, missingComposeInputs(environment));
    const secretName = /(?:^|_)(?:password|passwd|passphrase|secret|token|api_key|private_key)(?:$|_)/i;
    const reference = /^(?:\$[A-Za-z_][A-Za-z0-9_]*|\$\{[A-Za-z_][A-Za-z0-9_]*(?::?\?[^}]*)?\})$/;
    for (const [key, value] of environment) {
      if (typeof key !== 'string' || value === null || value === undefined || value === '') continue;
      const literal = String(value);
      const uriPassword = /^[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s/@]+)@/i.exec(literal)?.[1];
      // A numeric token cache lifetime configures caching and never supplies a token.
      const tokenCacheLifetime = /(?:^|_)TOKEN_CACHE_TTL_(?:MS|SECONDS)$/.test(key) &&
        /^\d+$/.test(literalComposeDefault(literal) ?? literal);
      const referencedName = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?-)/.exec(literal)?.[1];
      const credentialName = (!tokenCacheLifetime && (looksLikeCredential(key) || secretName.test(key))) ||
        Boolean(referencedName && referencedName !== key && (looksLikeCredential(referencedName) || secretName.test(referencedName)));
      if (!(credentialName && !reference.test(literal) && !optionalSecretReference(key, literal)) &&
          !(uriPassword && !reference.test(uriPassword))) continue;
      issues.push({ path: `services.${name}.environment.${key}`, code: 'compose-inline-credential',
        message: 'Use an environment reference for this credential and enter its value in secret storage.' });
    }
    const env = environment.flatMap(([key]) => typeof key === 'string' ? [key] : []);
    const volumes = composeVolumeMounts(svc.volumes, `services.${name}.volumes`, issues).map((volume) => volume.name);
    services.push({ name, source, ...(image ? { image } : {}),
      ...(typeof svc.pull_policy === 'string' ? { pullPolicy: svc.pull_policy } : {}), containerPorts: hostingTcpPorts(svc),
      inputs: names(env, /^[A-Za-z_][A-Za-z0-9_]{0,127}$/), volumes: names(volumes, composeName) });
  }
  const dependencies = services.flatMap(({ name: service }) =>
    dependencyEntries(model.services?.[service]?.depends_on).map(([dependency, options]) => ({
      service, dependency, required: !isRec(options) || options.required !== false,
      condition: isRec(options) && typeof options.condition === 'string' ? options.condition : 'service_started',
    })));
  return { services, issues, dependencies, missingInputs };
}

/** Read a Compose document and its overlays into a hosted manifest. */
export function parseCompose(texts: string | string[], options: ComposeOptions = {}): ParsedCompose {
  const { issues, merged, services } = readComposeModel(texts);
  if (!merged || !services) return { issues };

  for (const name of options.configuration?.omitServices ?? []) {
    if (!Object.hasOwn(services, name)) {
      issues.push({ path: `configuration.omitServices.${name}`, code: 'compose-service-missing', message: 'The omitted service is absent from Compose.' });
    }
    delete services[name];
  }
  for (const [name, settings] of Object.entries(options.configuration?.services ?? {})) {
    if (!Object.hasOwn(services, name)) {
      issues.push({ path: `configuration.services.${name}`, code: 'compose-service-missing', message: 'The hosting configuration names a service absent from Compose.' });
      continue;
    }
    const service = { ...services[name] as Rec };
    for (const field of settings.unset ?? []) delete service[field];
    const override = settings.compose ?? {};
    if (Object.hasOwn(override, 'x-platfolio')) {
      issues.push({ path: `configuration.services.${name}.compose`, code: 'compose-hosting-in-override', message: 'Supply Platfolio settings in hosting.' });
      continue;
    }
    services[name] = { ...service, ...override, ...(settings.hosting ? { 'x-platfolio': settings.hosting } : {}) };
  }

  const xp = options.configuration?.platform ?? (isRec(merged['x-platfolio']) ? merged['x-platfolio'] as Rec : {});
  const requires = isRec(xp.requires) ? xp.requires as Rec : {};
  const resources = isRec(xp.resources) ? xp.resources as Rec : {};
  const meta = isRec(xp.metadata) ? xp.metadata as Rec : {};

  const outServices: Rec = Object.create(null);
  // Declared separately from the mounts discovered below, and copied: this array was the *same object* as
  // resources.volumes, so every mount pushed into it mutated the declaration. The dedupe then compared a
  // list against itself and reported one volume where the author wrote two views of one disk.
  const declaredVolumes: Rec[] = Array.isArray(resources.volumes) ? [...(resources.volumes as Rec[])] : [];
  const mounts: { name: string; service: string; mountPath: string }[] = [];
  for (const [name, raw] of Object.entries(services)) {
    const svc = raw as Rec;
    scanService(name, svc, issues);
    const volumes = composeVolumeMounts(svc.volumes, `services.${name}.volumes`, issues);
    const svcX = isRec(svc['x-platfolio']) ? svc['x-platfolio'] as Rec : {};

    // A map-shaped `domains` is refused by name, not dropped. The field is a list of hosts; the per-environment
    // form is a DIFFERENT field (`environmentDomains`, D68) keyed by environment. Reading a map here would hit
    // the `Array.isArray(...) ? ... : []` below and silently produce a service with no hosts -- one plan short,
    // nothing malformed about it, exactly the "public: true got swallowed" shape this file has been fixed for
    // before. Two spellings of one fact is the bug; the refusal names the field that owns the claim.
    if ('domains' in svcX && !Array.isArray(svcX.domains)) {
      issues.push({
        path: `services.${name}.x-platfolio.domains`,
        code: 'compose-domains-must-be-a-list',
        message: `"${name}.x-platfolio.domains" is a map, but the production host list is a flat list. Per-environment hosts go in \`environmentDomains: { <environment>: [hosts] }\` (D68); \`domains\` itself may not be keyed by environment`,
      });
      continue;
    }

    // A managed marker turns a service into a provider-provisioned resource: locally it is a container,
    // hosted it is the provider's managed equivalent. Same name, same interface, different guarantees.
    const managed = typeof svcX.managed === 'string' ? svcX.managed : undefined;
    if (managed) {
      const kind = MANAGED_KINDS[managed];
      if (!kind) { issues.push({ path: `services.${name}.x-platfolio.managed`, code: 'compose-managed-unknown', message: `"${managed}" is not a managed kind we support (${Object.keys(MANAGED_KINDS).join(', ')})` }); continue; }
      const bucket = kind === 'postgres' ? 'database' : 'cache';
      (resources as Rec)[bucket] = { name, kind };
      continue;
    }

    const isBuilt = svc.build !== undefined && svc.build !== null;
    const committed = typeof svc.image === 'string' ? svc.image : undefined;
    // A built service takes its artifact from the resolver when one exists. A committed digest is still
    // honoured, because the CLI and the plan cache have no resolver; what changed is that the committed digest
    // is no longer REQUIRED for a fork to be installable (D54).
    const artifact = options.configuration?.services?.[name]?.artifact ?? name;
    const image = (isBuilt ? options.resolveArtifact?.(artifact) : options.resolvePreparedImage?.(name)) ?? committed;
    if (!image) {
      issues.push({ path: `services.${name}.image`, code: isBuilt ? 'no-artifact' : 'compose-image-unpinned',
        message: isBuilt
          // The actionable form of the rule: a build with no reported artifact is not a schema error, it is a
          // pipeline that has not run yet. Say which, so the operator publishes rather than guesses.
          ? `service "${name}" builds an image and none has been reported for it: publish one (POST /api/v1/instances/{instanceId}/artifacts) and the plan resolves. A digest is deliberately not committed to source control (D54)`
          : 'no image: the hosted model needs either a reported artifact for a build, or a digest-pinned image for a third-party service' });
      continue;
    }
    const { image: repo, digest } = splitImage(image);
    if (!digest) {
      issues.push({ path: `services.${name}.image`, code: 'compose-image-unpinned', message: `"${repo}" has no @sha256 digest; a tag is mutable and a plan that trusts one can be moved under a tenant (D16)${isBuilt ? ' -- report the built artifact instead of pinning a tag by hand (D54)' : ''}` });
      continue;
    }
    const deploy = isRec(svc.deploy) ? svc.deploy as Rec : {};
    const limits = isRec(deploy.resources) && isRec((deploy.resources as Rec).limits) ? ((deploy.resources as Rec).limits) as Rec : undefined;
    const resourceLimits = composeResourceLimits(name, svc, limits, issues);
    const port = hostingTcpPorts(svc)[0];
    const hostedReadiness = readinessPathSchema.safeParse(svcX.healthPath);
    if (svcX.healthPath !== undefined && !hostedReadiness.success) {
      issues.push({ path: `services.${name}.x-platfolio.healthPath`, code: 'compose-health-path',
        message: 'Use a relative HTTP readiness path without credentials, query parameters, or hostnames.' });
    }
    const healthPath = hostedReadiness.data ?? healthPathOf(svc.healthcheck);

    outServices[name] = {
      image: repo,
      digest,
      ...(port ? { port } : {}),
      ...(healthPath ? { healthPath } : {}),
      // A Compose `command` is canonically a LIST (`["start", "--x"]`), and a string is the other accepted
      // form. Reading only the string form silently dropped every list-valued command, which is how the
      // hosted Keycloak came up with no arguments at all and printed its own usage text -- the provider had a
      // correct `startCommand` path waiting for a value that never arrived. Elements containing whitespace are
      // quoted because Railway parses this string with a shell.
      ...(() => {
        const command = svc.command;
        if (typeof command === 'string') return command.length > 0 ? { start: command } : {};
        if (!Array.isArray(command) && !Array.isArray(svc.entrypoint) && typeof svc.entrypoint !== 'string') return {};
        // Entrypoint and command are composed into ONE provider start command, and the reason is a semantics
        // clash measured on 2026-11-13 by running the same description twice: Docker appends `command` to the
        // image's ENTRYPOINT, while Railway's `startCommand` REPLACES both and is run as a shell. Writing the
        // full path as the command worked on Railway and produced `Unknown option: '/opt/keycloak/bin/kc.sh'`
        // locally; writing the bare argument worked locally and produced an instant exit with no logs there.
        // Stating both parts is the only form that means the same thing in each runtime, which is what D50's
        // "one specification" actually requires -- it is not about file locations, it is about the semantics
        // surviving the move.
        const parts = [...(Array.isArray(svc.entrypoint) ? svc.entrypoint : typeof svc.entrypoint === 'string' ? [svc.entrypoint] : []),
          ...(Array.isArray(command) ? command : typeof command === 'string' ? [command] : [])].map(String);
        if (parts.length === 0) return {};
        return { start: parts.map((p) => (/\s/.test(p) ? `"${p.replace(/"/g, '\"')}"` : p)).join(' ') };
      })(),
      ...(options.publishedRecipe && svcX.bundledPostgres !== undefined ? { bundledPostgres: svcX.bundledPostgres } : {}),
      ...(typeof svcX.preDeploy === 'string' ? { preDeploy: svcX.preDeploy } : {}),
      ...(typeof svcX.rootDirectory === 'string' ? { rootDirectory: svcX.rootDirectory } : {}),
      ...(asNum(deploy.replicas) ? { replicas: asNum(deploy.replicas) } : {}),
      ...(resourceLimits ? { limits: resourceLimits } : {}),
      env: Object.fromEntries(environmentEntries(svc.environment).map(([key, value]) => [key, String(value ?? '')])),
      secrets: Array.isArray(svcX.secrets) ? svcX.secrets : [],
      references: Array.isArray(svcX.references) ? svcX.references : [],
      ...(Array.isArray(svcX.environments) ? { environments: svcX.environments } : {}),
      // Per-environment values (D56): environment name -> the entries of `environment` it replaces there.
      ...(isRec(svcX.environmentValues) ? { environmentValues: svcX.environmentValues as Record<string, Record<string, string>> } : {}),
      // Per-environment hosts (D68): environment name -> the full host list that environment serves, replacing
      // the derivation for that environment only. The sibling of `environmentValues`, same shape.
      ...(isRec(svcX.environmentDomains) ? { environmentDomains: svcX.environmentDomains as Record<string, string[]> } : {}),
      ...(typeof svcX.ownership === 'string' ? { ownership: svcX.ownership } : {}),
      domains: Array.isArray(svcX.domains) ? svcX.domains : [],
      dependsOn: dependencyEntries(svc.depends_on).map(([dependency]) => dependency),
      ...(isRec(svc.depends_on) ? { dependencyConditions: Object.fromEntries(Object.entries(svc.depends_on).map(([dependency, value]) =>
        [dependency, isRec(value) ? value.condition ?? 'service_started' : 'service_started'])) } : {}),
      public: svcX.public === true,
    };
    mounts.push(...volumes.map((volume) => ({ ...volume, service: name })));
  }

  const identity = isRec(xp.identity) ? xp.identity : { mode: 'none', clients: [] };
  const built = {
    apiVersion: 'platfolio.dev/v1alpha1',
    kind: 'Platform',
    metadata: {
      name: meta.name, version: meta.version, title: meta.title, summary: meta.summary,
      kind: meta.kind,
      // No inferred mode and no archetype fallback: pre-release software does not carry migration
      // shims, and a mode that silently became 'hosted' because staging was off would have hidden an
      // environment the author meant to have (D51).
      mode: meta.mode ?? 'development',
      ...(typeof meta.repository === 'string' ? { repository: meta.repository } : {}),
      ...(typeof meta.license === 'string' ? { license: meta.license } : {}),
    },
    spec: {
      requires: { platfolio: typeof requires.platfolio === 'string' ? requires.platfolio : '>=0.1.0 <1', ...(typeof requires.migrationWindow === 'string' ? { migrationWindow: requires.migrationWindow } : {}) },
      ...(xp.dataRecovery !== undefined ? { dataRecovery: xp.dataRecovery } : {}),
      // D34 had to be authorable here or the capability model was unreachable in the format it was
      // designed for: `provides` and `capabilities` were only reaching the manifest through hand-written
      // YAML, which is precisely the path D29 retired.
      ...(isRec(xp.provides) ? { provides: xp.provides } : {}),
      ...(Array.isArray(xp.capabilities) ? { capabilities: xp.capabilities } : {}),
      identity,
      environments: isRec(xp.environments) ? xp.environments : { production: { enabled: true }, staging: { enabled: false }, preview: { enabled: false } },
      resources: { ...resources, volumes: mergeVolumes({ volumes: declaredVolumes }, mounts) },
      services: outServices,
      dns: isRec(xp.dns) ? xp.dns : {},
      lifecycle: isRec(xp.lifecycle) ? xp.lifecycle : { onSuspend: 'scale-to-zero', onEject: [], onDelete: { graceDays: 30, backupAgeOutDays: 90 } },
      ...(isRec(xp.observability) ? { observability: xp.observability } : {}),
      ...(isRec(xp.release) ? { release: xp.release } : {}),
    },
  };

  if (issues.length) return { issues };
  // Parse into the *validated* model, not a hand-built object: the intermediate schema carries defaults
  // (replicas, ownership, dependsOn) that the plan builder reads as present. Handing back a shape that
  // only looks right is how an adapter drifts from the model it claims to target.
  const checked = (options.publishedRecipe ? PublishedManifestSchema : ManifestSchema).safeParse(built);
  if (!checked.success) {
    return {
      issues: issues.concat(checked.error.issues.map((i) => ({
        path: i.path.map(String).join('.'), code: 'compose-schema', message: i.message,
      }))),
    };
  }
  return { manifest: checked.data as Manifest, issues };
}

/**
 * The prod overlay: the same services, images replaced by the release pipeline's pinned coordinates, and
 * no build sections. Generated output -- editing it by hand is the drift the regenerate-and-compare gate
 * exists to catch, which is why the header says so.
 */
export function renderProdOverlay(baseText: string, pins: Record<string, { image: string; tag: string; digest: string }>,
  options: { includeOnlyPinned?: boolean } = {}): string {
  const base = parseComposeYaml(baseText);
  const services = isRec(base) && isRec(base.services) ? base.services : {};
  const lines: string[] = [
    '# GENERATED by the platfolio release pipeline -- do not edit by hand (D29).',
    '# Regenerate and compare: a hand edit here is a pinned image the release job did not build.',
    'services:',
  ];
  for (const [name, svc] of Object.entries(services)) {
    const pin = Object.hasOwn(pins, name) ? pins[name] : undefined;
    if (!isRec(svc)) continue;
    if (!pin) {
      if (options.includeOnlyPinned) lines.push(`  ${name}:`, '    profiles: !override [platfolio-outside-handover]');
      continue;
    }
    lines.push(`  ${name}:`);
    // Tag AND digest, not digest alone: measured against the API, `repo@sha256:…` is accepted and then
    // never deploys (E26), so a generated overlay that omits the tag would look pinned and be inert.
    lines.push(`    image: ${pin.image}:${pin.tag}@${pin.digest}`);
    if (options.includeOnlyPinned && svc.profiles !== undefined) lines.push('    profiles: !reset []');
    if (options.includeOnlyPinned) {
      const dependencies = dependencyEntries(svc.depends_on);
      const included = dependencies.filter(([dependency]) => !Object.hasOwn(services, dependency) || Object.hasOwn(pins, dependency));
      if (included.length !== dependencies.length) {
        // The destination operator sets up excluded dependencies before starting the pinned workloads.
        const replacement = Array.isArray(svc.depends_on) ? included.map(([dependency]) => dependency) : Object.fromEntries(included);
        lines.push('    depends_on: !override ' + JSON.stringify(replacement));
      }
    }
    // !reset is Compose's own way to remove an inherited key; without it a dev build: section would leak
    // into the hosted model and the release job's digest would be ignored in favour of local source.
    if (svc.build !== undefined) lines.push('    build: !reset null');
  }
  return `${lines.join('\n')}\n`;
}
