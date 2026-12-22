import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { candidateDigest, serverCandidateManifest, stagingCandidatePolicy, stagingCandidateStorage } from '../packages/integration-marketplace/src/staging-candidate.ts';
import { stagingArtifactReader, stagingR2Base } from '../packages/integration-marketplace/src/staging-artifact-read.ts';
import { boundedBody } from '../packages/integration-marketplace/src/response-body.ts';

const [dir] = process.argv.slice(2);
const env = process.env;
if (!dir || env.GITHUB_EVENT_NAME !== 'push') throw new Error('Publish only a protected staging candidate build');
const policy = stagingCandidatePolicy.parse(JSON.parse(env.PLATFOLIO_STAGING_INTEGRATION_POLICY ?? '{}'));
const storage = stagingCandidateStorage.parse(JSON.parse(env.PLATFOLIO_STAGING_CANDIDATE_S3 ?? '{}'));
const endpoint = new URL(storage.endpointUrl);
if (policy.artifactBase !== stagingR2Base(storage)) throw new Error('Candidate uploads and reads must use the same private R2 directory.');
const manifest = serverCandidateManifest.parse(JSON.parse(await readFile(join(dir, 'candidate.json'), 'utf8')));
if (manifest.sourceRef !== env.GITHUB_REF || manifest.sourceRef !== policy.sourceRef || manifest.commit !== env.GITHUB_SHA ||
    manifest.repository !== env.GITHUB_REPOSITORY || manifest.repository !== policy.repository || manifest.buildRunId !== env.GITHUB_RUN_ID ||
    manifest.buildAttempt !== Number(env.GITHUB_RUN_ATTEMPT) || basename(dir) !== manifest.receiptId) {
  throw new Error('The candidate does not belong to this protected workflow run');
}
const credentials = { ...env, AWS_ACCESS_KEY_ID: env.PLATFOLIO_STAGING_CANDIDATE_ACCESS_KEY,
  AWS_SECRET_ACCESS_KEY: env.PLATFOLIO_STAGING_CANDIDATE_SECRET_KEY, AWS_REGION: 'auto', AWS_EC2_METADATA_DISABLED: 'true' };
if (!credentials.AWS_ACCESS_KEY_ID || !credentials.AWS_SECRET_ACCESS_KEY) throw new Error('Configure the staging bucket write grant');
const files = await readdir(dir);
if (!files.includes('attestation.json') || !files.every(name => /^[a-zA-Z0-9][a-zA-Z0-9._-]+$/.test(name))) throw new Error('Use the attested build directory');
const directory = new URL(manifest.receiptId + '/', policy.artifactBase);
const reader = stagingArtifactReader(policy.artifactBase, credentials.AWS_ACCESS_KEY_ID, credentials.AWS_SECRET_ACCESS_KEY);
for (const file of [...files.filter(name => name !== 'candidate.json'), 'candidate.json']) {
  const bytes = await readFile(join(dir, file));
  try {
    execFileSync('aws', ['s3api', 'put-object', '--endpoint-url', endpoint.origin, '--bucket', storage.bucket,
      '--key', storage.prefix + manifest.receiptId + '/' + file, '--body', join(dir, file), '--if-none-match', '*',
      '--cache-control', 'private, max-age=31536000, immutable', '--no-cli-pager'], { env: credentials, stdio: 'pipe', timeout: 180_000 });
  } catch (error) {
    const prior = await reader(new URL(file, directory), { redirect: 'error', signal: AbortSignal.timeout(30_000) });
    if (!prior.ok || candidateDigest(await boundedBody(prior, bytes.length, 'candidate artifact')) !== candidateDigest(bytes)) {
      throw new Error('An immutable staging object could not be published: ' + file, { cause: error });
    }
    continue;
  }
  const reply = await reader(new URL(file, directory), { redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!reply.ok || candidateDigest(await boundedBody(reply, bytes.length, 'candidate artifact')) !== candidateDigest(bytes)) {
    throw new Error('Staging artifact readback failed: ' + file);
  }
}
console.log('Build receipt ' + manifest.receiptId);
