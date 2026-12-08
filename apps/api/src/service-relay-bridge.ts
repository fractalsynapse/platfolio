import { InvalidCursor, scopedCursor, validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { serviceRelayPaths, verifyServiceRelay, type ServiceRelayOperation } from '@platfolio/workspaces/marketplace-enrollment';
import type { ServiceEnrollment } from '../../../packages/contracts/src/service-advertisements.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

type Input<K extends ServiceRelayOperation['kind']> = Extract<ServiceRelayOperation, { kind: K }>;
type Result = { status: 200; body: object } | { status: 204 | 400 | 404 | 409 | 422 };

const outcome = { hidden: 404, conflict: 409, invalid: 422 } as const;
const maxSequence = BigInt('9223372036854775807');

export function bindServiceRelayBridge(contract: ProductContract, { store }: KernelContext, secret: string, origin: string) {
  const relay = store.serviceRelay;

  function route<K extends ServiceRelayOperation['kind']>(kind: K, name: string, decode: (fields: Groups, value: unknown, key: string) => Input<K>,
    handle: (source: ServiceEnrollment, input: Input<K>) => Promise<Result>, json = false) {
    const operation = contract.operations.get(name)!;
    const path = operationPath(contract.base, operation);
    const method = kind === 'inbox' || kind === 'target' ? 'GET' : 'PUT';
    if (path !== serviceRelayPaths[kind] || operation.method !== method || operation.installation !== 'hub' ||
        !operation.security.includes('InstallationGrant')) throw new Error('Service relay must match its installation grant contract');
    const parameters = declaredParameters(contract.api, operation);
    const header = parameters.find(({ in: where, name }) => where === 'header' && name === 'Idempotency-Key');
    return { method, path, async request(request: Request, raw: Groups) {
      const token = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
      if (!token) return productProblem(401);
      const key = request.headers.get('Idempotency-Key') ?? '';
      if (header && !validateAgainst(contract.api, header.schema, key).ok) return productProblem(400);
      const checked = validateParameters(contract.api, parameters.filter(({ in: where }) => where !== 'header'), raw);
      if (!checked.valid) return productProblem(400);
      const value: unknown = json ? await request.json().catch(() => null) : undefined;
      if (json ? !validateRequestBody(contract.api, name, value).ok : request.body !== null && await request.text() !== '') return productProblem(400);
      const input = decode(checked.input, value, key);
      const source = verifyServiceRelay(secret, origin, token, input);
      if (!source) return productProblem(401);
      try {
        const result = await handle(source, input);
        if (result.status === 204) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
        if (!('body' in result)) return productProblem(result.status);
        if (!validateResponse(contract.api, name, 200, result.body).ok) return productProblem(503);
        return Response.json(result.body, { headers: { 'Cache-Control': 'no-store' } });
      } catch (error) { return productProblem(error instanceof InvalidCursor ? 400 : 503); }
    } };
  }

  const routes = [
    route('key', 'registerServiceRelayKey', (_, key, requestKey) => ({ kind: 'key', key: key as Input<'key'>['key'], requestKey }),
      async (source, { key, requestKey }) => {
        const saved = await relay.register(source, key, requestKey);
        return saved.status === 'registered' ? { status: 200, body: saved.key } : { status: outcome[saved.status] };
      }, true),
    route('target', 'getServiceRelayTarget', ({ path, query }) => ({ kind: 'target', serviceId: String(path.serviceId), contractVersion: String(query.contractVersion) }),
      async (source, { serviceId, contractVersion }) => {
        const target = await relay.target(source, serviceId, contractVersion);
        return target ? { status: 200, body: target } : { status: 404 };
      }),
    route('inbox', 'listServiceRelayMessages', ({ query }) => ({ kind: 'inbox', ...query }), async (source, { cursor, limit = 30 }) => {
      const paging = scopedCursor(['service-relay', source.spokeId, source.registryDigest, limit]);
      const after = cursor ? paging.decode(cursor) : undefined;
      if (after && (!/^\d{1,19}$/.test(after) || BigInt(after) > maxSequence)) return { status: 400 };
      const rows = await relay.inbox(source, after, limit + 1);
      if (!rows) return { status: 404 };
      const items = rows.slice(0, limit).map(({ sequence: _, ...message }) => message);
      return { status: 200, body: { items, ...(rows.length > limit ? { nextCursor: paging.encode(rows[limit - 1]!.sequence) } : {}) } };
    }),
    route('message', 'sendServiceRelayMessage', ({ path }, value, requestKey) => ({ kind: 'message', messageId: String(path.messageId),
      envelope: value as Input<'message'>['envelope'], requestKey }), async (source, { messageId, envelope, requestKey }) => {
      const result = await relay.send(source, messageId, envelope, requestKey);
      return result.status === 'accepted' ? { status: 200, body: result.receipt } : { status: outcome[result.status] };
    }, true),
    route('acknowledgment', 'acknowledgeServiceRelayMessage', ({ path }, _, requestKey) => ({ kind: 'acknowledgment', messageId: String(path.messageId), requestKey }),
      async (source, { messageId }) => ({ status: await relay.acknowledge(source, messageId) ? 204 : 404 })),
  ];
  return routes;
}

export function startServiceRelayExpiry(relay: KernelContext['store']['serviceRelay'], failed: () => void) {
  let pending: Promise<void> | undefined;
  const sweep = () => { pending ??= relay.expire().catch(failed).finally(() => { pending = undefined; }); };
  sweep();
  const timer = setInterval(sweep, 60_000);
  timer.unref();
  return async () => { clearInterval(timer); await pending; };
}
