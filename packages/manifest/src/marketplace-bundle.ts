import type { MarketplacePlatformDescriptor } from '@platfolio/contracts';
import { parse as parseYaml } from 'yaml';
import { parseCompose, parseComposeDeploymentConfiguration } from './compose.ts';
import { parseInventory, validateInventory } from './inventory.ts';
import { looksLikeCredential, validateManifest } from './validate.ts';
import { sharedCredentialOutputs } from '../../contracts/src/deployment-dependency.ts';
import { composeDependencies } from './deployment-dependencies.ts';

function hasCredentialLiteral(value: unknown, path: readonly (string | number)[] = []): boolean {
  const variableReference = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/;
  if (path.length === 4 && (path[0] === 'x-platfolio' || path[0] === 'platform') && path[1] === 'dependencies' &&
      typeof path[2] === 'number' && path[3] === 'credentialOutputs' && sharedCredentialOutputs.safeParse(value).success) {
    return false;
  }
  if (Array.isArray(value)) return value.some((item, index) => {
    const assignment = typeof item === 'string' ? /^([\w-]+)=(.+)$/.exec(item) : null;
    return assignment ? looksLikeCredential(assignment[1]!) && !variableReference.test(assignment[2]!) : hasCredentialLiteral(item, [...path, index]);
  });
  return value !== null && typeof value === 'object' && Object.entries(value).some(([name, item]) =>
    (looksLikeCredential(name) && ['string', 'number'].includes(typeof item) && String(item).length > 0 &&
      !variableReference.test(String(item))) || hasCredentialLiteral(item, [...path, name]));
}

export function hasInlineRecipeCredentials(compose: string, configuration?: unknown) {
  return hasCredentialLiteral(parseYaml(compose, { uniqueKeys: true })) || hasCredentialLiteral(configuration);
}

export function marketplaceBundleManifest(
  recipe: NonNullable<MarketplacePlatformDescriptor['bundle']>,
  images: readonly string[],
  variant: 'shared-service' | 'hosted-application',
  version?: string,
  portable = false,
) {
  const deployment = recipe.deployment;
  const configuration = deployment && parseComposeDeploymentConfiguration(deployment.configuration);
  if (deployment && hasInlineRecipeCredentials(recipe.compose, configuration)) {
    throw new Error('Remove inline credentials from the publication files. Declare secret names in the companion inventory.');
  }
  // A reviewed release provides the exact pins for built and collected services.
  const releaseImage = (name: string) =>
    deployment && Object.hasOwn(deployment.services, name) ? deployment.services[name] : undefined;
  const parsed = parseCompose(recipe.compose, deployment ? {
    configuration: configuration!, publishedRecipe: portable,
    resolveArtifact: releaseImage, resolvePreparedImage: releaseImage,
  } : {});
  const inventory = parseInventory(recipe.inventory);
  const dependencies = composeDependencies(recipe.compose);
  if (dependencies.length && !portable) throw new Error('Dependency mappings require a reviewed portable release.');
  // In the portable source these are Compose substitutions. Provider plans take the
  // corresponding values from the buyer's runtime configuration and Vault.
  if (portable && parsed.manifest) {
    for (const { service, input } of dependencies.flatMap(dependency => dependency.inputs)) {
      const runtime = parsed.manifest.spec.services[service];
      if (!runtime || runtime.env[input] !== '${' + input + '}' || inventory.entries.some(entry =>
        entry.name === input && (!entry.service || entry.service === service))) {
        throw new Error('Place each dependency input exclusively through its reviewed capability.');
      }
      delete runtime.env[input];
    }
    for (const service of Object.values(parsed.manifest.spec.services)) {
      if (service.bundledPostgres && service.env.DATABASE_URL === '${DATABASE_URL}') delete service.env.DATABASE_URL;
    }
    for (const { name, service, kind } of inventory.entries) {
      if (!service || kind !== 'value' && kind !== 'secret') continue;
      const runtime = parsed.manifest.spec.services[service];
      if (runtime?.env[name] === '${' + name + '}') delete runtime.env[name];
    }
  }
  const generatedPublicDomain = parsed.manifest && Object.values(parsed.manifest.spec.services).some(({ public: visible }) => visible);
  if (!parsed.manifest || parsed.issues.length || inventory.issues.length ||
      validateInventory(inventory.entries, parsed.manifest).length ||
      validateManifest(parsed.manifest, Boolean(deployment && portable)).some(({ code }) =>
        !(code === 'kind-web-unreachable' && (variant === 'shared-service' || generatedPublicDomain)) &&
        !(code === 'image-tag-missing' && portable))) {
    throw new Error('Supply a valid deployment recipe and environment registry without inline credentials.');
  }
  const expected = new Set(Object.values(parsed.manifest.spec.services).map(({ image, digest }) => `${image}@${digest}`));
  if (!expected.size || expected.size !== images.length || new Set(images).size !== images.length ||
      images.some((image) => !expected.has(image))) throw new Error('The recipe must use exactly the released image pins.');
  if (deployment && (Object.keys(deployment.services).length !== Object.keys(parsed.manifest.spec.services).length ||
      Object.entries(parsed.manifest.spec.services).some(([name, { image, digest }]) => deployment.services[name] !== `${image}@${digest}`) ||
      (version !== undefined && parsed.manifest.metadata.version !== version))) {
    throw new Error('Supply the exact image pin for every deployed Compose service.');
  }
  const recovery = parsed.manifest.spec.dataRecovery;
  const probe = recovery && parsed.manifest.spec.services[recovery.service];
  if (recovery && (!probe?.public || recovery.previousSchema === recovery.schema)) {
    throw new Error('Declare a public recovery probe service and a distinct predecessor schema.');
  }
  return { manifest: parsed.manifest, inventory: inventory.entries, dependencies };
}
