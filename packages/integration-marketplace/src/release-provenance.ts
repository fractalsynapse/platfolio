import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { IntegrationState, IntegrationSubmission } from '../../contracts/src/integration-state.ts';
import { boundedBody } from './response-body.ts';

const gh = promisify(execFile);
const officialRepository = 'fractalsynapse/platfolio';
const fixedVersion = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
export const catalogSigners = z.record(z.string().regex(/^@platfolio\/[a-z][a-z0-9-]{0,62}$/), z.strictObject({
  repository: z.string().regex(/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/),
  workflow: z.string().regex(/^[a-zA-Z0-9_.-]+\.ya?ml$/),
  tagPrefix: z.string().regex(/^[a-zA-Z0-9_-]{1,80}-$/),
}));

function repository(source: string) {
  const url = new URL(source.replace(/^git\+/, ''));
  const match = url.pathname.match(/^\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)?(?:\.git)?\/?$/);
  if (url.origin === 'https://github.com' && !url.username && !url.password && !url.hash && !url.search && match?.[1]) {
    return match[1].toLowerCase();
  }
}

export async function publicOfficialBundles(request: typeof fetch, repo: string, artifact: Uint8Array) {
  const digest = 'sha256:' + createHash('sha256').update(artifact).digest('hex');
  const url = new URL('https://api.github.com/repos/' + repo + '/attestations/' + digest);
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
export function githubIntegrationProvenance(state: IntegrationState, token?: string, request: typeof fetch = fetch,
  signers: z.infer<typeof catalogSigners> = {}) {
  return async (submission: IntegrationSubmission): Promise<IntegrationSubmission['verified']> => {
    const { name, version, platfolioIntegration } = submission.release.evidence.manifest;
    const official = name.startsWith('@platfolio/');
    const declared = submission.release.evidence.repository?.url;
    const repo = repository(submission.source);
    const signer = platfolioIntegration.marketplaceCatalog && Object.hasOwn(signers, name)
      ? signers[name] : !platfolioIntegration.marketplaceCatalog
        ? { repository: officialRepository, workflow: 'release.yml', tagPrefix: '' } : undefined;
    if (!repo || !declared || repository(declared) !== repo ||
        (official ? repo !== signer?.repository || !fixedVersion.test(version) : !token)) return;
    const artifact = await state.artifact(submission.release.id);
    if (!artifact) return;
    const directory = await mkdtemp(join(tmpdir(), 'platfolio-integration-attestation-'));
    try {
      const tarball = join(directory, 'release.tgz');
      await writeFile(tarball, artifact.tarball, { flag: 'wx', mode: 0o600 });
      const bundlePath = join(directory, 'github-attestations.jsonl');
      if (!token) {
        const bundles = await publicOfficialBundles(request, repo, artifact.tarball);
        if (!bundles) return;
        // GitHub's public response provides candidate signatures. The CLI verifies the bytes and signer below.
        await writeFile(bundlePath, bundles, { flag: 'wx', mode: 0o600 });
      }
      const { stdout } = await gh('gh', [
        'attestation', 'verify', tarball, '--repo', repo,
        '--deny-self-hosted-runners', '--format', 'json',
        ...(!token ? ['--bundle', bundlePath] : []),
        ...(official && signer
          ? ['--signer-workflow', repo + '/.github/workflows/' + signer.workflow, '--source-ref', 'refs/tags/' + signer.tagPrefix + version]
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
