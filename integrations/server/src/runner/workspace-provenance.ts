import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const repository = 'fractalsynapse/platfolio';
const repositoryId = '1449570973';
export const stagingWorkspaceApi = 'https://staging-api.platfolio.dev';
export const stagingWorkspaceRef = 'refs/heads/staging';
const run = promisify(execFile);

export type WorkspaceAttestation = { payload: string; attestation: object; sourceRef: string };

export async function verifyWorkspaceAttestation(payload: Uint8Array, attestation: object, sourceRef: string,
  sourceCommit: string, issuerApi: string, verifier = '/usr/libexec/platfolio-server-runner/gh',
  trustedRoot?: string): Promise<void> {
  const staging = issuerApi === stagingWorkspaceApi;
  if (!/^[a-f0-9]{40}$/.test(sourceCommit) || (staging ? sourceRef !== stagingWorkspaceRef
    : !/^refs\/tags\/(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(sourceRef))) {
    throw new Error('Workspace attestation source is outside the local publisher policy');
  }
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-verified-workspace-'));
  try {
    const manifest = join(directory, 'manifest.json');
    const bundle = join(directory, 'attestation.json');
    await Promise.all([writeFile(manifest, payload, { mode: 0o600 }), writeFile(bundle, JSON.stringify(attestation), { mode: 0o600 })]);
    const workflow = repository + '/.github/workflows/' + (staging ? 'integration.yml' : 'release.yml');
    const { stdout } = await run(verifier, ['attestation', 'verify', manifest, '--bundle', bundle, '--repo', repository,
      '--signer-workflow', workflow, '--source-ref', sourceRef, '--source-digest', sourceCommit,
      '--deny-self-hosted-runners', '--predicate-type', 'https://slsa.dev/provenance/v1', '--format', 'json',
      ...(trustedRoot ? ['--custom-trusted-root', trustedRoot] : [])], {
      cwd: directory, timeout: 20_000, maxBuffer: 1024 * 1024,
      env: { PATH: '/usr/bin:/bin', GH_CONFIG_DIR: directory, GH_NO_UPDATE_NOTIFIER: '1' },
    });
    const verified: unknown = JSON.parse(stdout);
    if (!Array.isArray(verified) || !verified.some(item =>
      item?.verificationResult?.signature?.certificate?.sourceRepositoryIdentifier === repositoryId)) {
      throw new Error('Wrong attested workspace repository identity');
    }
  } catch {
    throw new Error('Workspace publisher attestation could not be verified');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
