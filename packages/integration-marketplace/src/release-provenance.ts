import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { IntegrationState, IntegrationSubmission } from '../../contracts/src/integration-state.ts';
import { boundedBody } from './response-body.ts';

const gh = promisify(execFile);
const officialRepository = 'fractalsynapse/platfolio';
const fixedVersion = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

function repository(source: string) {
  const url = new URL(source.replace(/^git\+/, ''));
  const match = url.pathname.match(/^\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)?(?:\.git)?\/?$/);
  if (url.origin === 'https://github.com' && !url.username && !url.password && !url.hash && !url.search && match?.[1]) {
    return match[1].toLowerCase();
  }
}

async function publicOfficialBundles(request: typeof fetch, tarball: Uint8Array) {
  const digest = 'sha256:' + createHash('sha256').update(tarball).digest('hex');
  const url = new URL('https://api.github.com/repos/' + officialRepository + '/attestations/' + digest);
  const response = await request(url, {
    headers: { accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return;
  }
  const data = JSON.parse((await boundedBody(response, 2 * 1024 * 1024, 'GitHub')).toString()) as {
    attestations?: Array<{ bundle?: object }>;
  };
  if (!Array.isArray(data.attestations)) return;
  const bundles = data.attestations.flatMap(({ bundle }) => bundle && typeof bundle === 'object' ? [JSON.stringify(bundle)] : []);
  return bundles.length ? bundles.join('\n') + '\n' : undefined;
}

/** GitHub artifact attestations can independently verify a tarball uploaded to npm. */
export function githubIntegrationProvenance(state: IntegrationState, token?: string, request: typeof fetch = fetch) {
  return async (submission: IntegrationSubmission): Promise<IntegrationSubmission['verified']> => {
    const official = submission.release.evidence.manifest.name.startsWith('@platfolio/');
    const declared = submission.release.evidence.repository?.url;
    const repo = repository(submission.source);
    const version = submission.release.evidence.manifest.version;
    if (!repo || !declared || repository(declared) !== repo ||
        (official ? repo !== officialRepository || !fixedVersion.test(version) : !token)) return;
    const artifact = await state.artifact(submission.release.id);
    if (!artifact) return;
    const directory = await mkdtemp(join(tmpdir(), 'platfolio-integration-attestation-'));
    try {
      const tarball = join(directory, 'release.tgz');
      await writeFile(tarball, artifact.tarball, { flag: 'wx', mode: 0o600 });
      const bundlePath = join(directory, 'github-attestations.jsonl');
      if (!token) {
        const bundles = await publicOfficialBundles(request, artifact.tarball);
        if (!bundles) return;
        // GitHub's public response provides candidate signatures. The CLI verifies the bytes and signer below.
        await writeFile(bundlePath, bundles, { flag: 'wx', mode: 0o600 });
      }
      const { stdout } = await gh('gh', [
        'attestation', 'verify', tarball, '--repo', repo,
        '--deny-self-hosted-runners', '--format', 'json',
        ...(!token ? ['--bundle', bundlePath] : []),
        ...(official
          ? ['--signer-workflow', repo + '/.github/workflows/release.yml', '--source-ref', 'refs/tags/' + version]
          : ['--signer-repo', repo]),
      ], { cwd: directory, env: { PATH: process.env.PATH, GH_CONFIG_DIR: directory, GH_TOKEN: token }, timeout: 15_000, maxBuffer: 1024 * 1024 });
      const attestations: unknown = JSON.parse(stdout);
      if (Array.isArray(attestations) && attestations.length) {
        return { kind: official ? 'platfolio_attestation' : 'npm_provenance', evidence: JSON.stringify(attestations) };
      }
    } catch {
      return;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  };
}
