import { execFile } from 'node:child_process';
import { statfs, readFile } from 'node:fs/promises';
import { X509Certificate } from 'node:crypto';
import { hostname } from 'node:os';
import { promisify } from 'node:util';
import type { Model } from './http.ts';
import type { ServerConfig } from './config.ts';

declare const PLATFOLIO_RUNNER_BUILD_VERSION: string;

export const runnerVersion = typeof PLATFOLIO_RUNNER_BUILD_VERSION === 'undefined' ? '0.1.1' : PLATFOLIO_RUNNER_BUILD_VERSION;

export const execute = promisify(execFile);
export const docker = '/usr/bin/docker';

export async function hostSnapshot(settings: Pick<ServerConfig, 'domain'>): Promise<Model['ServerRunnerHost']> {
  const release = Object.fromEntries((await readFile('/etc/os-release', 'utf8')).split('\n').filter(line => /^[A-Z_]+=/.test(line))
    .map(line => { const [key, ...value] = line.split('='); return [key, value.join('=').replace(/^["']|["']$/g, '')]; }));
  const arch = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'arm64' : undefined;
  if (!arch || !(release.ID === 'debian' && /^(12|13)(\.|$)/.test(release.VERSION_ID ?? '') ||
      release.ID === 'rhel' && /^(9|10)(\.|$)/.test(release.VERSION_ID ?? ''))) {
    throw new Error('Use Debian 12/13 or RHEL 9/10 on x86_64 or arm64.');
  }
  return { hostname: hostname(), distribution: release.ID as 'debian' | 'rhel', architecture: arch, distributionVersion: release.VERSION_ID!,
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
