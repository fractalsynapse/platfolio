import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { satisfiesRange } from '../../contracts/src/infra.ts';
import { pluginLock, pluginProfile, type PluginLock, type PluginProcess, type PluginRole } from '../../contracts/src/plugin-profile.ts';
import { pluginSdkVersion, type PluginContribution, type PluginFactory } from '../../plugin-sdk/src/index.ts';
import type { ExtensionDescriptor } from './extension.ts';

export const pluginDirectory = '.platfolio/plugins';

export function digestBytes(input: string | Uint8Array) {
  return 'sha256:' + createHash('sha256').update(input).digest('hex');
}

export function digestJson(input: unknown) {
  return digestBytes(JSON.stringify(input, (_key, value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left === right ? 0 : 1))
    : value));
}

export function checkPluginLock(lock: PluginLock) {
  const used = new Set<string>();
  const available = {
    'hub/api': ['installation', 'extension'],
    'spoke/api': ['hosting', 'extension', 'deployment-dependencies'],
    'spoke/installation-worker': ['hosting', 'extension', 'deployment-dependencies'],
    'spoke/support-worker': ['extension'],
    'hub/ci': ['installation'],
    'spoke/ci': ['installation'],
    'spoke/managed-action': ['runner'],
  } satisfies Partial<Record<`${PluginRole}/${PluginProcess}`, string[]>>;

  for (const { selection, manifest } of lock.plugins) {
    const { id, sdk, config } = manifest.platfolio;
    const version = '(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)';
    if (!new RegExp('^\\^?' + version + '$').test(sdk) || !satisfiesRange(pluginSdkVersion, sdk)) {
      throw new Error('Incompatible plugin SDK for ' + id);
    }
    if (selection.package !== manifest.name ||
        !selection.roles.every((role) => manifest.platfolio.roles.includes(role)) ||
        !selection.processes.every((process) => manifest.platfolio.processes.includes(process))) {
      throw new Error('Plugin selection does not match the package declaration for ' + id);
    }
    for (const [key, value] of Object.entries(selection.config)) {
      const type = typeof value === 'object' ? 'credentialRef' : typeof value;
      if (!Object.hasOwn(config, key) || config[key] !== type) throw new Error('Invalid plugin setting ' + id + '.' + key);
    }
    for (const key of Object.keys(config)) {
      if (!Object.hasOwn(selection.config, key)) throw new Error('Missing plugin setting ' + id + '.' + key);
    }
    for (const role of selection.roles) {
      for (const process of selection.processes) {
        const target = `${role}/${process}` as const;
        const supported = (available as Partial<Record<typeof target, readonly string[]>>)[target];
        if (!supported || manifest.platfolio.capabilities.some((capability) => !supported.includes(capability))) {
          throw new Error('Plugin contribution is unsupported in ' + target + ' for ' + id);
        }
        const key = target + '/' + id;
        if (used.has(key)) throw new Error('Duplicate plugin ' + key);
        used.add(key);
      }
    }
  }
}

export interface PluginSnapshot {
  lock: PluginLock;
  modules: Record<string, string>;
}

export function readPluginSnapshot(directory = resolve(pluginDirectory)): PluginSnapshot {
  const profile = pluginProfile.parse(JSON.parse(readFileSync(resolve(directory, 'profile.json'), 'utf8')));
  const lock = pluginLock.parse(JSON.parse(readFileSync(resolve(directory, 'profile.lock.json'), 'utf8')));
  const dependencies = readFileSync(resolve(directory, 'pnpm-lock.yaml'), 'utf8');
  if (digestJson(profile) !== lock.selectionDigest ||
      digestJson(profile.plugins) !== digestJson(lock.plugins.map(({ selection }) => selection)) ||
      digestBytes(dependencies) !== lock.dependencyDigest) {
    throw new Error('Plugin profile differs from its lock. Rebuild the reviewed profile.');
  }
  const modules = Object.fromEntries(lock.plugins.map(({ moduleDigest }) => [
    moduleDigest, readFileSync(resolve(directory, 'modules', moduleDigest.slice(7) + '.mjs')).toString('base64'),
  ]));
  checkPluginSnapshot({ lock, modules });
  return { lock, modules };
}

function checkPluginSnapshot({ lock, modules }: PluginSnapshot) {
  checkPluginLock(lock);
  for (const { moduleDigest, manifest } of lock.plugins) {
    const source = modules[moduleDigest];
    if (!source || digestBytes(Buffer.from(source, 'base64')) !== moduleDigest) {
      throw new Error('Plugin module does not match the lock for ' + manifest.platfolio.id);
    }
  }
}

export function assertPluginProfile(digest: string, expected: string | undefined) {
  if (digest !== expected) throw new Error('The candidate does not match the locked plugin profile');
}

export { pluginProfileHeader } from '../../contracts/src/installation-runtime.ts';

export async function loadPlugins(role: PluginRole, process: PluginProcess, snapshot: PluginSnapshot = readPluginSnapshot()) {
  checkPluginSnapshot(snapshot);
  const digest = digestJson(snapshot.lock);
  const loaded = await Promise.all(snapshot.lock.plugins.filter(({ selection }) =>
    selection.roles.includes(role) && selection.processes.includes(process)).map(async ({ selection, manifest, moduleDigest }) => {
    const id = manifest.platfolio.id;
    const source = snapshot.modules[moduleDigest]!;
    const module = await import('data:text/javascript;base64,' + source) as { default?: PluginFactory };
    if (typeof module.default !== 'function') throw new Error('Plugin must export a default factory for ' + id);
    const context = { role, process, config: structuredClone(selection.config) };
    const contribution = await module.default(context);
    const capabilities = {
      hosting: contribution?.hosting, installation: contribution?.installation,
      runner: contribution?.runner, extension: contribution?.start,
      'deployment-dependencies': contribution?.deploymentDependencies,
    };
    const actual = Object.entries(capabilities).filter(([, value]) => value !== undefined).map(([name]) => name).sort();
    if (digestJson(actual) !== digestJson([...manifest.platfolio.capabilities].sort())) {
      throw new Error('Plugin contributions do not match the manifest for ' + id);
    }
    return { id, context, contribution, moduleDigest };
  }));
  function collect<K extends keyof PluginContribution>(key: K): NonNullable<PluginContribution[K]>[] {
    return loaded.flatMap(({ contribution }) => {
      const value = contribution[key];
      return value == null ? [] : [value];
    });
  }
  const extensions: ExtensionDescriptor[] = loaded.flatMap(({ id, context, contribution }) => {
    const start = contribution.start;
    if (!start) return [];
    return [{
      id: 'external-' + id,
      async onBoot() {
        const lifetime = new AbortController();
        try {
          const dispose = await start(context, lifetime.signal);
          return async () => { lifetime.abort(); await dispose?.(); };
        } catch (error) {
          lifetime.abort();
          throw error;
        }
      },
    }];
  });
  return {
    digest, hosting: collect('hosting'), installation: collect('installation'),
    runners: collect('runner'), deploymentDependencies: loaded.flatMap(({ contribution, moduleDigest }) =>
      (contribution?.deploymentDependencies ?? []).map(dependency => ({ dependency, moduleDigest }))), extensions,
  };
}

/** Reject an unexpected release digest before loading any candidate package. */
export async function loadCandidatePlugins(role: PluginRole, expected: string | undefined) {
  const snapshot = readPluginSnapshot();
  assertPluginProfile(digestJson(snapshot.lock), expected);
  return loadPlugins(role, 'ci', snapshot);
}
