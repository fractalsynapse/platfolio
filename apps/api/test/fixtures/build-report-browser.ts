import { randomUUID } from 'node:crypto';
import { createIdentityFixture, signToken } from '@platfolio/contracts';
import { githubFixtureCommit, githubFixtureNextCommit, githubFixtureRepo, githubFixtureUpdateCommit } from '../../../control-plane/test/fixtures-github-connection.ts';
import { artifactImages, artifactNamespace } from '../../../../packages/deployments/src/artifacts/marketplace-artifacts.ts';
import { registryBuildNamespace } from '../../../../packages/contracts/src/spoke-registry-key.ts';
import { copyImage } from '../../../../packages/deployments/src/artifacts/customer-marketplace-retention.ts';

export async function browserBuildReport(options: {
  api: string; team: string; source: string; registry: string; image: string; platformId: string; version: string;
  candidate: { image: string; platformId: string; version: string };
}) {
  const identity = createIdentityFixture();
  const endpoint = options.api + '/api/v2/worker/release-artifacts';
  async function retainImage({ image, platformId, version }: typeof options.candidate) {
    const source = artifactImages({ origin: 'http://' + image.split('/')[0] }, artifactNamespace(platformId, version), [image])[0]!;
    const repo = registryBuildNamespace(options.team, 'compose-from-github') + '/web';
    const target = { repo, digest: source.digest, tag: 'sha-' + source.digest.slice(7) };
    await copyImage({ origin: options.source }, { origin: options.registry }, source, target);
    return target;
  }
  const [initial, update] = await Promise.all([retainImage(options), retainImage(options.candidate)]);
  return {
    jwk: identity.jwk,
    registryImage: initial,
    async publish(buildId: string, run: 'production' | 'staging' | 'update') {
      const target = run === 'update' ? update : initial;
      const ref = 'refs/tags/' + ({ production: '0.1.0', staging: '0.1.1', update: '0.1.2' }[run]);
      const commits = { production: githubFixtureCommit, staging: githubFixtureNextCommit, update: githubFixtureUpdateCommit };
      const runs = { production: '2', staging: '3', update: '4' };
      const commit = commits[run];
      const token = signToken(identity, { issuer: 'https://token.actions.githubusercontent.com', audience: endpoint + '#' + buildId + (run === 'production' ? '-2' : '-1'),
        extra: { iat: Math.floor(Date.now() / 1000), repository: githubFixtureRepo, repository_id: '123', sha: commit,
          workflow_sha: commit, workflow_ref: githubFixtureRepo + '/.github/workflows/build.yaml@' + ref,
          ref, event_name: 'workflow_dispatch', run_id: runs[run], run_attempt: '1' } });
      const reply = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json',
        authorization: 'Bearer ' + token, 'Idempotency-Key': randomUUID() }, body: JSON.stringify({ connectionId: 'included',
        observedAt: new Date().toISOString(), artifacts: [{ service: 'web', digest: target.digest, repository: target.repo }] }) });
      return { status: reply.status, digest: target.digest };
    },
  };
}
