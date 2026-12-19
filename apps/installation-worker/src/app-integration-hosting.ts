import { createHash, createHmac } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  appBucketInputs, appProviderScope, r2Input, verifiedR2Bucket, type AppProviderScope, type R2Input,
} from '../../../packages/contracts/src/app-provider-integrations.ts';
import type { HostingTarget } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { InfraPlan } from '../../../packages/contracts/src/infra.ts';
import type { customerOpenBao } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { publicHttpsRequest } from '../../../packages/deployments/src/hosting/public-https.ts';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
type Vault = ReturnType<typeof customerOpenBao>;
type AppWorker<K extends keyof Vault> = { team: string; bao: Pick<Vault, K> };
type R2Grant = NonNullable<Awaited<ReturnType<Vault['readR2Grant']>>>['grant'];
type BucketAdapter = {
  attachBucket(input: { accountId: string; bucketName: string; credentialRef: string;
    head(endpoint: string, bucket: string): Promise<boolean> }): Promise<unknown>;
};

function address(teamId: string, target: HostingTarget, plan: InfraPlan) {
  const scope = appProviderScope.safeParse({
    teamId, appId: target.id, environment: plan.environments[0]?.name,
  }).data;
  if (scope && teamId === target.teamId && plan.teamId === teamId && plan.instanceId === target.id &&
      target.provider === plan.provider && plan.environments.length === 1) return scope;
}

async function headBucket(grant: R2Grant, endpoint: string, bucket: string, request: typeof fetch, at = new Date()) {
  const host = grant.accountId + '.r2.cloudflarestorage.com';
  if (endpoint !== 'https://' + host || bucket !== grant.bucket) return false;
  const path = '/' + bucket;
  const timestamp = at.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = timestamp.slice(0, 8);
  const scope = day + '/auto/s3/aws4_request';
  const headers = 'host;x-amz-content-sha256;x-amz-date';
  const body = sha('');
  const canonical = ['HEAD', path, '', 'host:' + host + '\nx-amz-content-sha256:' + body + '\nx-amz-date:' + timestamp + '\n',
    headers, body].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + grant.secretAccessKey, day), 'auto'), 's3'), 'aws4_request');
  const signature = hmac(key, ['AWS4-HMAC-SHA256', timestamp, scope, sha(canonical)].join('\n')).toString('hex');
  const response = await request(endpoint + path, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(8_000),
    headers: { 'x-amz-date': timestamp, 'x-amz-content-sha256': body, authorization:
      'AWS4-HMAC-SHA256 Credential=' + grant.accessKeyId + '/' + scope + ', SignedHeaders=' + headers + ', Signature=' + signature } });
  return response.ok;
}

export async function checkedR2(worker: AppWorker<'readR2Grant'>, binding: object, bundleDigest: string,
  target: HostingTarget, plan: InfraPlan, request = publicHttpsRequest(['HEAD'])) {
  const scope = address(worker.team, target, plan);
  const inputs = appBucketInputs(plan);
  const current = scope && await worker.bao.readR2Grant(scope);
  const input = inputs[0];
  const adapter = binding as BucketAdapter;
  if (!scope || inputs.length !== 1 || !input || input.names.length !== Object.keys(r2Input).length ||
      new Set(input.names).size !== input.names.length || !current || input.service !== current.grant.service ||
      plan.environments[0]!.services.find(({ name }) => name === input.service)?.secrets.some(({ name, source }) =>
        Object.hasOwn(r2Input, name) && source !== 'customer-held') || typeof adapter.attachBucket !== 'function') return;
  const { grant, version } = current;
  const endpoint = 'https://' + grant.accountId + '.r2.cloudflarestorage.com';
  if (target.appIntegrations?.r2 && !isDeepStrictEqual(target.appIntegrations.r2,
    { bucket: grant.bucket, endpoint, service: input.service, vaultRevision: version, bundleDigest })) return;
  let verified = false;
  const result = await adapter.attachBucket({
    accountId: grant.accountId, bucketName: grant.bucket, credentialRef: grant.credentialRef,
    async head(candidate, bucket) {
      if (verified) throw new Error('The bucket grant was already verified');
      verified = await headBucket(grant, candidate, bucket, request);
      return verified;
    },
  });
  const bucket = verifiedR2Bucket.parse(result);
  if (!verified || bucket.bucket !== grant.bucket || bucket.endpoint !== endpoint || bucket.credentialRef !== grant.credentialRef) return;
  return {
    evidence: { bucket: grant.bucket, endpoint, service: input.service, vaultRevision: version, bundleDigest },
    values: { ...bucket, accessKeyId: grant.accessKeyId, secretAccessKey: grant.secretAccessKey },
    address: scope,
  };
}
export type CheckedR2 = NonNullable<Awaited<ReturnType<typeof checkedR2>>>;
export function bucketValue(attachment: CheckedR2 | undefined, address: AppProviderScope, service: string, name: R2Input) {
  if (attachment?.evidence.service === service && isDeepStrictEqual(attachment.address, address)) return attachment.values[r2Input[name]];
}
