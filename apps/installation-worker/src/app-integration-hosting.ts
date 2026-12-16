import { createHash, createHmac } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  appBucketInputs, appProviderScope, r2Input, serverCompose, serverDeployment, observedServerDeployment, verifiedR2Bucket, type AppIntegrationEvidence, type AppProviderScope,
  type R2Input, type ServerConnection, type ServerDeployment, type ServerPayload,
} from '../../../packages/contracts/src/app-provider-integrations.ts';
import type { CustomerHostingCommand, HostingTarget } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { InfraPlan, StateSnapshot } from '../../../packages/contracts/src/infra.ts';
import type { ServerRunner } from '../../../integrations/server/src/index.ts';
import type { SshOptions } from '../../../integrations/server/src/ssh.ts';
import type { Reply } from './commands.ts';
import type { customerOpenBao } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { publicHttpsRequest } from '../../../packages/deployments/src/hosting/public-https.ts';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
type Vault = ReturnType<typeof customerOpenBao>;
type AppWorker<K extends keyof Vault> = { team: string; bao: Pick<Vault, K> };
type ServerGrant = NonNullable<Awaited<ReturnType<Vault['readServerGrant']>>>['grant'];
type R2Grant = NonNullable<Awaited<ReturnType<Vault['readR2Grant']>>>['grant'];
type ServerAdapter = {
  openSshServerRunner: (options: SshOptions) => ServerRunner;
  connect: (connection: ServerConnection, worker: ServerRunner) =>
    Record<'preview' | 'deploy' | 'status' | 'redeploy' | 'rollback' | 'rollbackCheck',
      (pin: ServerDeployment, payload: ServerPayload) => Promise<unknown>>;
};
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

function selectedRunner(grant: ServerGrant, binding: object) {
  const adapter = binding as ServerAdapter;
  if (typeof adapter?.openSshServerRunner !== 'function' || typeof adapter?.connect !== 'function') return;
  async function credential(candidate: ServerConnection) {
    if (!isDeepStrictEqual(grant.connection, candidate)) throw new Error('The SSH connection differs from the authorized target');
    return 'password' in grant ? grant.password : grant.privateKey;
  }
  const runner = adapter.openSshServerRunner('password' in grant ? { password: credential } : { key: credential });
  return { runner, server: adapter.connect(grant.connection, runner) };
}

function renderServer(plan: InfraPlan, ingress: NonNullable<AppIntegrationEvidence['server']>['ingress']) {
  const environment = plan.environments[0]!;
  const domain = environment.domains[0];
  if (environment.databases.length || environment.buckets.length || environment.domains.length > 1 ||
      environment.volumes?.some(volume => volume.sizeMB !== undefined || volume.existingVolumeId) ||
      (domain && (!ingress || domain.service !== ingress.service ||
        (!domain.host.endsWith('.generated.invalid') && domain.host !== ingress.hostname))) ||
      environment.services.length > 100 || environment.services.some(service => service.replicas !== 1 ||
        service.preDeployCommand || service.bundledPostgres || service.sharedIdentity || service.references?.length ||
        service.secrets.some(({ source }) => source !== 'customer-held'))) {
    return;
  }
  const inputs = environment.services.flatMap(({ name: service, secrets }) => secrets.map(({ name }) => ({
    service, name, variable: 'BOUND_INPUT_' + sha(JSON.stringify([service, name])).toUpperCase(),
  })));
  const compose = serverCompose.safeParse({
    services: Object.fromEntries(environment.services.map(service => {
      const attached = environment.volumes?.filter(({ service: name }) => name === service.name) ?? [];
      return [service.name, {
        image: service.image, cpus: service.limits.cpu, mem_limit: service.limits.memoryMB + 'm', restart: 'unless-stopped',
        ...(service.command ? { command: ['/bin/sh', '-c', service.command.replaceAll('$', '$$$$')] } : {}),
        environment: Object.fromEntries([
          ...service.env.flatMap(({ name, literal }) => literal === undefined ? [] : [[name, literal.replaceAll('$', '$$$$')]]),
          ...inputs.filter(item => item.service === service.name).map(({ name, variable }) => [name, '${' + variable + ':?}']),
        ]),
        ...(domain?.service === service.name && ingress ? { ports: ['127.0.0.1:' + ingress.port + ':' + domain.port] } : {}),
        ...(attached.length ? { volumes: attached.map(({ name, mountPath }) => ({ type: 'volume', source: name, target: mountPath })) } : {}),
      }];
    })),
    ...(environment.volumes?.length ? { volumes: Object.fromEntries(environment.volumes.map(({ name }) => [name, {}])) } : {}),
  }).data;
  if (compose) return { compose, inputs, planDigest: 'sha256:' + sha(JSON.stringify(compose)) };
}

export async function serverConnectionStatus(worker: AppWorker<'readServerGrant'>, binding: object, reply: Reply) {
  const configured = await worker.bao.readServerGrant(worker.team);
  const selected = configured && selectedRunner(configured.grant, binding);
  if (!configured || !selected) return reply(503, null);
  const { grant } = configured;
  const verified = await selected.runner.hostKey(grant.connection) === grant.connection.hostKeyFingerprint;
  return reply(200, { id: 'server', integrationId: 'server', label: grant.label, teamId: worker.team,
    status: verified ? 'verified' : 'failed', allowedResources: [grant.targetId] });
}

export async function serverAppOperation(worker: AppWorker<'readServerGrant' | 'readServerPlacement' | 'appSecrets'>, binding: object, bundleDigest: string,
  { target, plan, mode }: Extract<CustomerHostingCommand, { action: 'hosting-app-provider' }>['body'], reply: Reply,
  attachment?: CheckedR2, request = publicHttpsRequest(['GET'])) {
  const scope = address(worker.team, target, plan);
  if (!scope || target.provider !== 'server') return reply(404, null);
  const [connection, placement] = await Promise.all([worker.bao.readServerGrant(worker.team), worker.bao.readServerPlacement(scope)]);
  // A dedicated project identifier prevents two grants from pointing to the same Compose project.
  const project = 'pf-' + sha(JSON.stringify([scope.teamId, scope.appId, scope.environment])).slice(0, 32);
  if (!connection || !placement || placement.grant.targetId !== connection.grant.targetId ||
      target.workspaceId !== connection.grant.targetId || placement.grant.project !== project) {
    return reply(422, { message: 'Authorize the Server project for this app and environment in Vault.' });
  }
  const selected = selectedRunner(connection.grant, binding);
  if (!selected) return reply(503, { message: 'Enable a Server release with Compose hosting support.' });
  const { ingress } = placement.grant;
  const rendered = renderServer(plan, ingress);
  if (!rendered) return reply(422, { message: 'Use pinned Compose services with supported inputs and storage. Public services need a matching operator-configured HTTPS route.' });
  const evidence = { targetId: connection.grant.targetId, project, vaultRevision: connection.version + ':' + placement.version,
    planDigest: rendered.planDigest, bundleDigest, ...(ingress ? { ingress } : {}) };
  if (mode !== 'preview' && !isDeepStrictEqual(target.appIntegrations?.server, evidence)) {
    return reply(409, { message: 'The authorized Server placement or adapter changed. Request a fresh review.' });
  }
  const pin = serverDeployment.parse({
    project, images: Object.values(rendered.compose.services).map(({ image }) => image), planDigest: evidence.planDigest,
  });
  const useValues = mode === 'apply' || mode === 'redeploy' || mode === 'rollback';
  const entries = await Promise.all(rendered.inputs.map(async ({ service, name, variable }) => {
    const value = !useValues ? 'unused-readback' : Object.hasOwn(r2Input, name)
      ? bucketValue(attachment, scope, service, name as R2Input)
      : await worker.bao.appSecrets.read({ appId: scope.appId, environment: scope.environment, name }, service);
    return [variable, value] as const;
  }));
  if (entries.some(([, value]) => !value)) return reply(422, { message: 'Place the required secrets in Vault before deploying.' });
  if (useValues && !target.serverOperation) return reply(409, { message: 'Open and approve the current Server operation.' });
  const payload = { ...(target.serverOperation ? { operation: target.serverOperation } : {}), compose: rendered.compose, secrets: Object.fromEntries(entries) as ServerPayload['secrets'] };
  const actions = { preview: 'preview', apply: 'deploy', observe: 'status', redeploy: 'redeploy', 'rollback-check': 'rollbackCheck', rollback: 'rollback' } as const;
  const readback = observedServerDeployment.parse(await selected.server[actions[mode]](pin, payload));
  if (mode === 'preview') return reply(200, { server: evidence });
  if (mode === 'rollback-check') return reply(204, null);
  if (readback.state !== 'healthy' || readback.services?.length !== plan.environments[0]!.services.length) {
    return reply(mode === 'observe' ? 204 : 503, null);
  }
  const services: StateSnapshot['services'] = [];
  for (const planned of plan.environments[0]!.services) {
    const service = readback.services.find(item => item.name === planned.name && item.image === planned.image);
    if (!service) return reply(503, null);
    services.push({ name: service.name, environment: scope.environment, externalId: service.containerId, deploymentId: service.containerId,
      image: service.image, deployedDigest: planned.digest, status: 'live', rawStatus: 'healthy', numReplicas: 1 });
  }
  const domains: StateSnapshot['domains'] = [];
  if (plan.environments[0]!.domains.length && ingress) {
    const path = plan.environments[0]!.services.find(({ name }) => name === ingress.service)?.healthPath ?? '/';
    const destination = new URL('https://' + ingress.hostname);
    destination.pathname = path;
    const response = await request(destination.href, { redirect: 'error', signal: AbortSignal.timeout(8_000) });
    await response.body?.cancel();
    if (!response.ok) return reply(503, { message: 'The Server containers are running. Check the configured public HTTPS route.' });
    domains.push({ host: ingress.hostname, environment: scope.environment, targetService: ingress.service, dnsStatus: 'verified', certificateStatus: 'issued' });
  }
  const snapshot: StateSnapshot = { instanceId: target.id, projectExternalId: project, capturedAt: new Date().toISOString(), services, domains,
    placement: { workspaceId: connection.grant.targetId, workspaceName: connection.grant.label, projectName: project }, ceilings: [] };
  return reply(200, snapshot);
}
