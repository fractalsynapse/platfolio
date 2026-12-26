import { randomUUID } from 'node:crypto';
import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { spokeAcquisitions, spokeRetention } from '@platfolio/catalog';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { VerifyAcquisition } from '@platfolio/deployments/drafts';
import type { KernelContext } from '@platfolio/kernel';
import { PrivateRegistryReleaseStatusSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { bindOperatorReader } from './operator-reader.ts';
import type { Groups, PlatformCatalogOperation, RemoteCatalog } from './public-operations.ts';
import { stagingPlatformBrowsePath } from './staging-platform.ts';
import { identifyOperator } from './operator.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

export function bindSpokeAcquisitions(contract: ProductContract, context: KernelContext, config: BootConfig,
  request: typeof fetch, installationId: string, siteOrigin: string) {
  const customer = config.customerLaunch;
  const worker = customer && customerLaunch(customer, request);
  const scope = (personId: string, teamId: unknown) => ({ personId, teamId: String(teamId) });
  const retention = spokeRetention(context.store, installationId, siteOrigin, async (teamId, record, mode) => {
    if (!worker || teamId !== worker.teamId) return;
    const result = await worker.call(mode === 'sync' ? 'registry-release-sync' : 'registry-release-status', record.acquisition);
    return result.ok ? PrivateRegistryReleaseStatusSchema.parse(result.body) : undefined;
  });
  const verify: VerifyAcquisition = async (target, app, receipt) => {
    if (!worker || worker.teamId !== target.teamId) return false;
    const result = await worker.call('marketplace-verify-receipt', {
      target: { ...app, teamId: target.teamId, provider: 'railway' }, receipt,
    });
    return Boolean(result.ok && (result.body as { verified?: unknown } | null)?.verified === true);
  };
  const browse: RemoteCatalog | undefined = worker && (async (path, query) => {
    const result = await worker.call('marketplace-product-browse', { path, query });
    if (result.ok && result.body && typeof result.body === 'object') return result.body;
    if (!result.ok && result.status === 404) return;
    throw new Error('The hub catalog is unavailable');
  });
  const browsePreview = worker && (async (incoming: Request, operation: PlatformCatalogOperation, groups: Groups) => {
    if (!incoming.headers.has('authorization')) return;
    const actor = await identifyOperator(context, incoming);
    if (actor.status !== 200 || !(await context.store.getTeamMember(worker.teamId, actor.operator.person.id)).ok) return;
    const result = await worker.call('marketplace-extension-bridge', {
      method: 'POST', path: stagingPlatformBrowsePath, requestKey: randomUUID(), body: JSON.stringify({ operation, ...groups }),
    }).catch(() => undefined);
    if (!result?.ok || !result.body || typeof result.body !== 'object' || !('result' in result.body)) return;
    const { result: body } = result.body;
    if (validateResponse(contract.api, operation, 200, body).ok) return body;
  });
  const receipts = spokeAcquisitions(context.store, worker && ((teamId, input, requestKey) =>
    teamId === worker.teamId ? worker.call('marketplace-product-acquire', { ...input, requestKey }) :
      Promise.resolve({ ok: false, status: 404 })), browse && (async (platformId) => {
    const data = await browse('/platforms/' + encodeURIComponent(platformId), {});
    if (!validateResponse(contract.api, 'getPlatform', 200, data).ok) return;
    const platform = data as components['schemas']['Listing'];
    if (platform.id === platformId) return platform.title;
  }));
  return {
    browse, browsePreview, verify, readOperation: retention.readOperation, retryOperation: retention.retry, readRetention: retention.read,
    readers: [
      bindOperatorReader(contract, context, 'listReceipts', async (personId, { path, query }) => {
        const body = await receipts.list(scope(personId, path.teamId), typeof query.limit === 'number' ? query.limit : 30,
          typeof query.cursor === 'string' ? query.cursor : undefined);
        return body ? { status: 200, body } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'getReceipt', async (personId, { path }) => {
        const body = await receipts.read(scope(personId, path.teamId), String(path.receiptId));
        return body ? { status: 200, body } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'getRetainedRelease', (personId, { path }) =>
        retention.read(scope(personId, path.teamId), String(path.receiptId))),
    ],
    routes: [
      bindProtectedOperation(contract, context, 'acquireRelease', ({ operator, path, body, headers }) =>
        receipts.acquire(scope(operator.person.id, path.teamId), body as components['schemas']['Acquire'],
          headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'retainRelease', ({ operator, path, headers }) =>
        retention.start(scope(operator.person.id, path.teamId), String(path.receiptId), headers.get('Idempotency-Key')!)),
    ],
    retainTool: bindRecordTool(contract, 'retainRelease', (args, personId) =>
      retention.start(scope(personId, args.teamId), String(args.receiptId), String(args.requestKey))),
    retryTool: bindRecordTool(contract, 'retryOperation', async (args, personId) =>
      await retention.retry(personId, String(args.operationId), String(args.requestKey)) ?? { status: 404 }, 'retry'),
  };
}
