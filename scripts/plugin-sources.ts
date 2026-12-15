import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, relative, resolve, sep } from 'node:path';
import { digestBytes } from '../packages/kernel/src/plugin-loader.ts';

const npmVersion = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*@(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[a-zA-Z0-9.-]+)?$/;
const tagName = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const packedName = /^\.\/[a-zA-Z0-9_./-]+\.tgz#sha256:[a-f0-9]{64}$/;

export function portablePluginSource(source: string) {
  return npmVersion.test(source) || source.startsWith('git+https://') || packedName.test(source);
}

export function withinPluginDirectory(parent: string, path: string) {
  const child = relative(parent, path);
  return child !== '..' && !child.startsWith('..' + sep) && !child.startsWith(sep);
}

export function pluginCommand(command: string, args: string[], cwd: string) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function pack(source: string, destination: string, root: string) {
  mkdirSync(destination, { recursive: true });
  const entries = JSON.parse(pluginCommand('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', destination, source], root)) as {
    filename: string;
  }[];
  const filename = entries[0]?.filename;
  if (!filename || basename(filename) !== filename || entries.length !== 1) throw new Error('Expected one plugin package');
  return 'file:./' + relative(root, resolve(destination, filename));
}

export function resolvePluginSource(source: string, scratch: string, working: string, index: number, expectedCommit?: string) {
  if (npmVersion.test(source)) return { specifier: source };
  const destination = resolve(scratch, 'packages', String(index));
  if (source.startsWith('git+https://')) {
    const url = new URL(source.slice(4));
    const tag = url.hash.slice(1);
    if (url.username || url.password || url.search || !tagName.test(tag)) {
      throw new Error('Use an HTTPS Git URL with a specific tag and without embedded credentials');
    }
    url.hash = '';
    const checkout = resolve(scratch, 'git-' + String(index));
    mkdirSync(checkout);
    pluginCommand('git', ['init', '--quiet', checkout], scratch);
    pluginCommand('git', ['fetch', '--depth=1', '--no-tags', url.href, 'refs/tags/' + tag], checkout);
    const commit = pluginCommand('git', ['rev-parse', 'FETCH_HEAD^{commit}'], checkout);
    if (expectedCommit && expectedCommit !== commit) throw new Error('Plugin tag moved: ' + tag);
    pluginCommand('git', ['checkout', '--quiet', '--detach', commit], checkout);
    return { specifier: pack(checkout, destination, scratch), commit };
  }
  if (packedName.test(source)) {
    const [path, digest] = source.split('#') as [string, string];
    const archive = realpathSync(resolve(working, path));
    if (!withinPluginDirectory(working, archive) || digestBytes(readFileSync(archive)) !== digest) {
      throw new Error('Packed plugin does not match its reviewed path and digest');
    }
    return { specifier: pack(archive, destination, scratch) };
  }
  if (!source.startsWith('./') && !source.startsWith('../') && !source.startsWith('/')) {
    throw new Error('Use an exact npm version, an HTTPS Git tag, a local directory, or a digest-pinned tarball');
  }
  return { specifier: pack(realpathSync(resolve(working, source)), destination, scratch) };
}
