/// <reference path="../../../apps/web/src/raw-imports.d.ts" />
import { verify } from 'node:crypto';
import { loadSpec, validateAgainst } from '@platfolio/api-contract';
import type { components } from '../../../packages/api-contract/src/generated/product.d.ts';
import { opaqueCredential, runnerOperations, type RunnerAction } from '../../../packages/web-session/src/protocol.ts';
import {
  fetchNativeRunnerAsset, nativePublisherForAsset, runnerNativeTrust, runnerPublicKey, verifyRunnerInstallProfile,
} from '../src/fleet/server-runner-wire.ts';
import { renderConfiguredRunnerInstaller, renderDiscoveryRunnerInstaller } from '../src/runner/installer.ts';
import runnerContract from '../../../design/openapi.yaml?raw';
import { productApiOrigin, productClient } from '../../../apps/web/src/server/product.ts';
import { openProviderFlow } from '../../../apps/web/src/server/provider-flow.ts';
import { redirect, returnToRunner, safeDestination, type RequestIdentity } from '../../../apps/web/src/server/session.ts';
import { webSession } from '../../../apps/web/src/server/session-service.ts';

type Cookies = Parameters<typeof returnToRunner>[0];
export type RunnerSignInContext = { cookies: Cookies; locals: { identity: RequestIdentity; browserOrigin: string }; url: URL };
type Model = components['schemas'];
type Attachment = { filename: string } & ({ content: string } | { download: string });

async function submitRunnerAction(request: Request, access: string, intent: RunnerAction) {
  const [method, route] = runnerOperations[intent.operation];
  const path = route.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(intent.path[name]!));
  const submit = () => fetch(new URL('/api/v2' + path, productApiOrigin()), {
    method, redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json', 'Idempotency-Key': intent.key },
    body: JSON.stringify(intent.body), signal: AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]),
  });
  // An interrupted response can be reconciled by submitting the original request key.
  return submit().catch(() => request.signal.aborted ? undefined : submit().catch(() => undefined));
}

async function readLauncher(origin: string, asset: string, limit: number) {
  const response = await fetchNativeRunnerAsset(new URL(origin), new URL(asset), AbortSignal.timeout(15_000));
  const reader = response.body?.getReader();
  if (!response.ok || !reader || Number(response.headers.get('content-length') ?? 0) > limit) throw new Error('Invalid Server launcher');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error('Invalid Server launcher size');
      chunks.push(chunk.value);
    }
    return Buffer.concat(chunks);
  } finally {
    await reader.cancel();
  }
}

async function renderInstaller(intent: RunnerAction, data: unknown, origin: string, session: Model['Session']): Promise<Attachment | undefined> {
  if (intent.operation === 'prepareSharedServerFleetInstaller') {
    const prepared = data as Model['SharedServerFleetInstaller'];
    return { filename: prepared.filename, download: prepared.download.href };
  }
  const settings = runnerNativeTrust(process.env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP);
  if (!settings?.jobKey) return;
  const spec = loadSpec(runnerContract);
  const ownerEmail = session.verifiedPrimaryEmail;
  if (intent.operation === 'prepareServerRunnerDiscoveryInstallers') {
    const installer = (data as Model['ServerRunnerDiscoveryInstallerBatch']).installers[0];
    const pin = installer?.profile.packages[0];
    const publisher = pin && nativePublisherForAsset(settings.publishers, pin.publisherKeyId, pin.launcher);
    if (!installer || !pin || !publisher) return;
    const [launcher, signature] = await Promise.all([readLauncher(publisher.origin, pin.launcher, 65536),
      readLauncher(publisher.origin, pin.launcher + '.sig', 64)]);
    if (!verify(null, launcher, runnerPublicKey(publisher.key), signature)) return;
    return { filename: installer.fileName, content: renderDiscoveryRunnerInstaller(installer, spec, launcher.toString('utf8'),
      { issuer: origin, issuerKey: settings.jobKey, publisherKey: publisher.key, ...(ownerEmail ? { ownerEmail } : {}) }) };
  }
  if (intent.operation === 'prepareServerRunnerInstallers') {
    const installer = (data as Model['ServerRunnerInstallBatch']).installers[0];
    const verified = installer && verifyRunnerInstallProfile(installer.profile, settings.jobKey);
    if (!validateAgainst(spec, { $ref: '#/components/schemas/ServerRunnerInstallProfilePayload' }, verified).ok) return;
    const profile = verified as Model['ServerRunnerInstallProfilePayload'];
    const pin = profile.target.package;
    const publisher = pin && nativePublisherForAsset(settings.publishers, pin.publisherKeyId, pin.launcher);
    if (!installer || !publisher || profile.target.scope.teamId !== intent.teamId ||
        profile.target.scope.installationId !== session.installationId || !Array.isArray(intent.body.targetIds) || !intent.body.targetIds.includes(installer.targetId)) return;
    const launcher = await readLauncher(publisher.origin, pin.launcher, 65536);
    return { filename: installer.fileName, content: renderConfiguredRunnerInstaller(installer, spec, launcher.toString('utf8'),
      { issuer: profile.target.issuer, issuerKey: settings.jobKey, publisherKey: publisher.key, ...(ownerEmail ? { ownerEmail } : {}) }) };
  }
}

export async function resumeRunnerAction(request: Request, cookies: Cookies, origin: string, destination: string,
  binding: string, intent: RunnerAction, access: string, session: Model['Session']): Promise<Response> {
  const finish = (result: string) => returnToRunner(cookies, origin, destination, result);
  try {
    const client = productClient(request, access);
    const owner = await client.GET('/teams/{teamId}', { params: { path: { teamId: intent.teamId } } }).catch(() => undefined);
    if (owner?.data?.role !== 'owner') return finish('access');
    if (intent.operation === 'approvePlan' || intent.operation === 'applyPlan') {
      const current = await client.GET('/plans/{planId}', { params: { path: { planId: intent.path.planId! } } }).catch(() => undefined);
      const plan = current?.data;
      const runnerPlan = plan && (plan.serverRunnerRollout || plan.serverSpoke || plan.serverFabricPlacement ||
        plan.action === 'renew_server_certificates' || plan.action === 'change_shared_server_fleet');
      if (!plan || !runnerPlan || plan.scope.teamId !== intent.teamId || plan.scope.installationId !== session.installationId || plan.digest !== intent.body.digest) return finish('changed');
    }
    const response = await submitRunnerAction(request, access, intent);
    if (!response) return finish('uncertain');
    if (!response.ok) return finish([409, 412, 422].includes(response.status) ? 'changed'
      : [401, 403, 404].includes(response.status) ? 'access' : 'uncertain');
    const data: unknown = await response.json();
    if (intent.combinedPlan) {
      const approval = data as { id: string };
      const apply = await submitRunnerAction(request, access, { ...intent, operation: 'applyPlan',
        body: { digest: intent.body.digest!, approvalId: approval.id } });
      if (!apply?.ok) return finish(apply && [409, 412, 422].includes(apply.status) ? 'changed' : 'uncertain');
      const operation = await apply.json() as { id: string };
      const id = encodeURIComponent(operation.id);
      const target = safeDestination(destination);
      if (intent.combinedPlan === 'certificate') return redirect(target.split('?')[0] + '?operation=' + id);
      if (intent.combinedPlan === 'rollout') {
        const team = owner.data;
        const rollout = await client.GET('/teams/{teamId}/server-runner-rollouts/{rolloutId}', {
          params: { path: { teamId: intent.teamId, rolloutId: operation.id } },
        }).catch(() => undefined);
        const gateway = rollout?.data?.targets.find(row => row.target.targetId === operation.id && row.target.workspaceIngressRevision);
        const path = '/dashboard/teams/' + encodeURIComponent(team.slug) + '/connections/server-runners/rollouts/' + id;
        return redirect(gateway ? path + '/targets/' + id : path);
      }
      return redirect('/dashboard/operations/' + id);
    }
    if (intent.operation === 'beginServerRunnerDnsAuthorization') {
      return openProviderFlow((data as { href?: string }).href) ?? finish('uncertain');
    }
    if (intent.operation === 'prepareSharedServerFleetInstaller' || intent.operation === 'prepareServerRunnerInstallers' ||
        intent.operation === 'prepareServerRunnerDiscoveryInstallers') {
      const attachment = await renderInstaller(intent, data, origin, session);
      if (!attachment) return finish('download-unavailable');
      const state = opaqueCredential();
      await webSession({ action: 'begin', state, browser: binding, handoff: {
        verifier: opaqueCredential(), destination, runnerAttachment: { ...attachment, teamId: intent.teamId },
      } });
      return finish('download-' + state);
    }
    return finish('updated');
  } catch {
    return finish('uncertain');
  }
}
