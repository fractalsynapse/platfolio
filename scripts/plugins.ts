import { mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { pluginLock, pluginManifest, pluginProcess, pluginProfile, pluginRole, type PluginLock, type PluginSelection } from '../packages/contracts/src/plugin-profile.ts';
import { checkPluginLock, digestBytes, digestJson, pluginDirectory, readPluginSnapshot } from '../packages/kernel/src/plugin-loader.ts';
import { pluginCommand, portablePluginSource, resolvePluginSource, withinPluginDirectory } from './plugin-sources.ts';

const working = realpathSync(process.cwd());
const directory = resolve(working, pluginDirectory);
const [command, operation, value, ...flags] = process.argv.slice(2).filter((argument) => argument !== '--');
if (command !== 'plugin') throw new Error('Usage: pnpm run platfolio -- plugin <command>');
const options = [value, ...flags].filter((item): item is string => item !== undefined);
const option = (name: string) => options[options.indexOf(name) + 1];
const role = options.includes('--profile') ? pluginRole.parse(option('--profile')) : undefined;
const processes = options.includes('--process') ? option('--process')?.split(',').map((name) => pluginProcess.parse(name)) : undefined;
const config = options.includes('--config') ? JSON.parse(option('--config') ?? '') as PluginSelection['config'] : undefined;
type Draft = Omit<PluginSelection, 'package' | 'processes'> & Partial<Pick<PluginSelection, 'package' | 'processes'>>;

function readJson(path: string): unknown { return JSON.parse(readFileSync(path, 'utf8')); }

function persist(path: string, contents: string | Uint8Array, scratch: string) {
  mkdirSync(dirname(path), { recursive: true });
  const next = resolve(scratch, 'next');
  writeFileSync(next, contents);
  // The build directory lives beside the profile so rename stays on one filesystem.
  renameSync(next, path);
}

async function materialize(draft: Draft[], previous: PluginLock) {
  const scratch = resolve(directory, '.build-lock');
  mkdirSync(scratch);
  let repositories: string | undefined;
  try {
    repositories = mkdtempSync(resolve(tmpdir(), 'platfolio-plugins-'));
    const resolver = repositories;
    writeFileSync(resolve(repositories, 'package.json'), JSON.stringify({ name: 'platfolio-profile', private: true }));
    const workspace = fileURLToPath(new URL('..', import.meta.url));
    const pnpm = (args: string[]) => pluginCommand('pnpm', ['--dir', resolver, ...args], workspace);
    const sources = new Map<string, ReturnType<typeof resolvePluginSource>>();
    for (const entry of draft) {
      if (sources.has(entry.source)) continue;
      const original = previous.plugins.find(({ selection }) => selection.source === entry.source);
      sources.set(entry.source, resolvePluginSource(entry.source, repositories, working, sources.size, original?.sourceCommit));
    }
    // Discover installed root package names from the isolated lock importer after each source is added.
    const names = new Map<string, string>();
    const packageJson = resolve(repositories, 'package.json');
    for (const [source, { specifier }] of sources) {
      pnpm(['add', '--ignore-scripts', '--save-exact', specifier]);
      const { dependencies } = readJson(packageJson) as { dependencies: Record<string, string> };
      const name = Object.keys(dependencies).find((item) => ![...names.values()].includes(item));
      if (!name) throw new Error('Each package can have only one source in a profile lock');
      names.set(source, name);
    }
    // Adding a source writes the lock. An empty profile still needs its own
    // lock when the last plugin is removed in CI.
    if (sources.size) pnpm(['install', '--frozen-lockfile', '--ignore-scripts']);
    else pnpm(['install', '--lockfile-only', '--no-frozen-lockfile', '--ignore-scripts']);
    const lockBytes = readFileSync(resolve(repositories, 'pnpm-lock.yaml'));
    const modules = new Map<string, Uint8Array>();
    const plugins: PluginLock['plugins'] = [];
    for (const entry of draft) {
      const name = names.get(entry.source)!;
      if (entry.package && name !== entry.package) throw new Error('Package identity changed: ' + entry.package);
      const root = realpathSync(resolve(repositories, 'node_modules', name));
      const pkg = readJson(resolve(root, 'package.json')) as Record<string, unknown>;
      const manifest = pluginManifest.parse({ name: pkg.name, version: pkg.version, platfolio: pkg.platfolio });
      const input = realpathSync(resolve(root, manifest.platfolio.entry));
      if (!withinPluginDirectory(root, input)) throw new Error('Plugin entry leaves its package');
      const result = await build({
        absWorkingDir: root, entryPoints: [input], platform: 'node', format: 'esm', target: 'node22',
        bundle: true, write: false, logLevel: 'silent', metafile: true, legalComments: 'inline',
      });
      const files = result.outputFiles;
      if (files.length !== 1 || Object.values(result.metafile.outputs).some(({ imports }) =>
        imports.some(({ external, path }) => external && !path.startsWith('node:') && !builtins.has(path)))) {
        throw new Error('Plugin must bundle to one standalone ESM module with only Node built-ins');
      }
      const bytes = files[0]!.contents;
      const moduleDigest = digestBytes(bytes);
      modules.set(moduleDigest, bytes);
      const sourceCommit = sources.get(entry.source)?.commit;
      plugins.push({
        manifest, moduleDigest, ...(sourceCommit ? { sourceCommit } : {}),
        selection: { ...entry, package: name, processes: entry.processes ?? manifest.platfolio.processes },
      });
    }
    const profile = pluginProfile.parse({ schemaVersion: 1, plugins: plugins.map(({ selection }) => selection) });
    const lock: PluginLock = { schemaVersion: 1, selectionDigest: digestJson(profile), dependencyDigest: digestBytes(lockBytes), plugins };
    checkPluginLock(lock);
    for (const [digest, bytes] of modules) persist(resolve(directory, 'modules', digest.slice(7) + '.mjs'), bytes, scratch);
    persist(resolve(directory, 'pnpm-lock.yaml'), lockBytes, scratch);
    persist(resolve(directory, 'profile.json'), JSON.stringify(profile, null, 2) + '\n', scratch);
    persist(resolve(directory, 'profile.lock.json'), JSON.stringify(lock, null, 2) + '\n', scratch);
    if (modules.size || previous.plugins.length) {
      for (const filename of readdirSync(resolve(directory, 'modules'))) {
        if (/^[a-f0-9]{64}\.mjs$/.test(filename) && !modules.has('sha256:' + filename.slice(0, -4))) {
          rmSync(resolve(directory, 'modules', filename));
        }
      }
    }
    return lock;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    if (repositories) rmSync(repositories, { recursive: true, force: true });
  }
}

const builtins = new Set(builtinModules);
const previous = operation === 'build'
  ? pluginLock.parse(readJson(resolve(directory, 'profile.lock.json')))
  : readPluginSnapshot(directory).lock;
if (operation === 'list' || operation === 'check') {
  const selected = previous.plugins.filter(({ selection }) => !role || selection.roles.includes(role));
  if ((options.includes('--portable') || operation === 'check' && process.env.CI === 'true') &&
      previous.plugins.some(({ selection }) => !portablePluginSource(selection.source))) {
    throw new Error('A deployment profile cannot use an unpacked local plugin directory');
  }
  console.log(options.includes('--digest') ? digestJson(previous) : JSON.stringify(selected, null, 2));
} else if (operation === 'build' || operation === 'add' || operation === 'update' || operation === 'remove') {
  const draft: Draft[] = operation === 'build'
    ? pluginProfile.parse(readJson(resolve(directory, 'profile.json'))).plugins
    : previous.plugins.map(({ selection }) => selection);
  if (operation !== 'build' && !role) throw new Error('Select --profile hub or --profile spoke');
  if (operation === 'add' && value && !value.startsWith('--')) {
    draft.push({ source: value, roles: [role!], ...(processes ? { processes } : {}), config: config ?? {} });
  } else if ((operation === 'remove' || operation === 'update') && value) {
    const index = draft.findIndex((entry) => entry.package === value && entry.roles.includes(role!));
    const current = draft[index];
    if (!current) throw new Error('Plugin is not installed in this profile');
    if (operation === 'remove') {
      const roles = current.roles.filter((item) => item !== role);
      draft.splice(index, 1, ...(roles.length ? [{ ...current, roles }] : []));
    } else {
      if (!options.includes('--source') && !config) throw new Error('Specify --source or --config for an update');
      const next = options.includes('--source') ? option('--source') : current.source;
      if (!next) throw new Error('A plugin source is required');
      for (const [entryIndex, entry] of draft.entries()) {
        if (entry.package === current.package) {
          draft[entryIndex] = { ...entry, source: next, config: entryIndex === index ? config ?? current.config : entry.config };
        }
      }
    }
  } else if (operation !== 'build') {
    throw new Error('Specify a source or package name');
  }
  console.log(digestJson(await materialize(draft, previous)));
} else {
  throw new Error('Usage: pnpm run platfolio -- plugin <add|list|update|remove|check|build> [source or package] [--profile hub|spoke]');
}
