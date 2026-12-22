import { execFile } from 'node:child_process';
import { stat, statfs, readFile } from 'node:fs/promises';
import { X509Certificate } from 'node:crypto';
import { hostname } from 'node:os';
import { promisify } from 'node:util';
import type { Model } from './http.ts';
import type { ServerConfig } from './config.ts';

declare const PLATFOLIO_RUNNER_BUILD_VERSION: string;

export const runnerVersion = typeof PLATFOLIO_RUNNER_BUILD_VERSION === 'undefined' ? '0.1.1' : PLATFOLIO_RUNNER_BUILD_VERSION;

export const execute = promisify(execFile);
export const docker = '/usr/bin/docker';
export const installedRunner = '/usr/bin/platfolio-server-runner';

/** Package installation alone does not replace processes already executing the old inode. */
export async function runsInstalledRunner(unit: string) {
  try {
    const result = await execute('/usr/bin/systemctl', ['show', '--property=MainPID', '--value', unit], { timeout: 3000 });
    const pid = result.stdout.trim();
    if (!/^[1-9][0-9]*$/.test(pid)) return false;
    const [processFile, nativeFile] = await Promise.all([stat('/proc/' + pid + '/exe'), stat(installedRunner)]);
    return processFile.dev === nativeFile.dev && processFile.ino === nativeFile.ino;
  } catch {
    return false;
  }
}

export async function hostSnapshot(settings: Pick<ServerConfig, 'domain'>): Promise<Model['ServerRunnerHost']> {
  const osRelease = await readFile('/etc/os-release', 'utf8').catch(() => readFile('/usr/lib/os-release', 'utf8')).catch(() => '');
  const release = Object.fromEntries(osRelease.split('\n').filter(line => /^[A-Z_]+=/.test(line))
    .map(line => { const [key, ...value] = line.split('='); return [key, value.join('=').replace(/^["']|["']$/g, '')]; }));
  const arch = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'arm64' : undefined;
  const format = (await readFile('/usr/share/platfolio-server-runner/package-format', 'utf8')
    .catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; return ''; })).trim();
  // Existing packages do not have format metadata. Their installers supported these two distributions.
  const distribution = format === 'deb' || !format && release.ID === 'debian' ? 'debian'
    : format === 'rpm' || !format && release.ID === 'rhel' ? 'rhel' : undefined;
  if (!arch || !distribution) throw new Error('Install the signed DEB or RPM runner package for this host and CPU.');
  const releaseVersion = release.VERSION_ID ?? '';
  const distributionVersion = /^[0-9]{1,3}(?:\.[0-9]{1,3}){0,2}$/.test(releaseVersion) ? releaseVersion : '0';
  return { hostname: hostname(), distribution, architecture: arch, distributionVersion,
    runnerVersion, workspaceDomain: settings.domain };
}

export async function hostPreflight(settings: Pick<ServerConfig, 'domain' | 'certificate'>, directory: string): Promise<Model['ServerRunnerPreflight']> {
  const checked = (result: boolean) => result ? 'passed' as const : 'failed' as const;
  const [compose, storage, registry, ingress] = await Promise.all([
    execute(docker, ['compose', 'version', '--short'], { timeout: 10_000 }).then(() =>
      execute(docker, ['info', '--format', '{{.ServerVersion}}'], { timeout: 10_000 })).then(() => true, () => false),
    statfs(directory).then(info => info.bavail * info.bsize >= 2_147_483_648, () => false),
    fetch('https://ghcr.io/v2/', { signal: AbortSignal.timeout(8000), redirect: 'error' })
      .then(res => res.ok || res.status === 401, () => false),
    readFile(settings.certificate).then(value => {
      const certificate = new X509Certificate(value);
      return certificate.checkHost('platfolio-check.' + settings.domain) !== undefined &&
        Date.parse(certificate.validFrom) <= Date.now() && Date.parse(certificate.validTo) > Date.now();
    }).catch(() => false),
  ]);
  return { service: 'passed', compose: checked(compose), storage: checked(storage), registry: checked(registry), ingress: checked(ingress) };
}
