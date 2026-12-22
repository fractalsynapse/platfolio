import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const leaseSeconds = 15;
const conservativeLifetimeMs = 9_000;
const key = Buffer.from('/platfolio/gateway/member').toString('base64');

type Reply = {
  ID?: string;
  TTL?: string;
  succeeded?: boolean;
  header?: { revision?: string };
};
type Grant = { deadline: number; epoch: number };
type Request = (path: string, body: object) => Promise<unknown>;

/** The legacy controller's exact last ownership epoch is its etcd create revision. */
export async function releaseLegacyGatewayEpoch(request: Request, epoch: number) {
  if (!Number.isSafeInteger(epoch) || epoch < 1) throw new Error('Invalid legacy gateway ownership epoch');
  const decision = await request('/v3/kv/txn', {
    compare: [{ key, result: 'EQUAL', target: 'CREATE', create_revision: String(epoch) }],
    success: [{ request_delete_range: { key } }],
  }) as Reply;
  return decision.succeeded === true;
}

/** Use etcd's linearizable transaction to acquire or extend the same exclusive lease. */
export function gatewayLease(request: Request, clock = () => performance.now()) {
  const value = Buffer.from(randomUUID()).toString('base64');
  let owned = false;
  let epoch: number | undefined;

  async function acquire(previousEpoch?: number): Promise<Grant | undefined> {
    const started = clock();
    const lease = await request('/v3/lease/grant', { TTL: String(leaseSeconds) }) as Reply;
    if (!lease.ID || !/^-?\d+$/.test(lease.ID) || Number(lease.TTL) < leaseSeconds) return;
    const success = [{ request_put: { key, value, lease: lease.ID } }];
    const attempt = (compare: object) => request('/v3/kv/txn', { compare: [{ key, result: 'EQUAL', ...compare }], success }) as Promise<Reply>;
    const adopting = !owned && previousEpoch !== undefined;
    let decision = owned ? await attempt({ target: 'VALUE', value })
      : adopting ? await attempt({ target: 'CREATE', create_revision: String(previousEpoch) })
      : await attempt({ target: 'VERSION', version: '0' });
    if (owned && !decision.succeeded) {
      owned = false;
      epoch = undefined;
      decision = await attempt({ target: 'VERSION', version: '0' });
    }
    if (!decision.succeeded || clock() - started >= conservativeLifetimeMs) return;
    owned = true;
    epoch ??= adopting ? previousEpoch : Number(decision.header?.revision);
    if (!Number.isSafeInteger(epoch) || epoch < 1) return;
    return { epoch, deadline: started + conservativeLifetimeMs };
  }

  async function release() {
    if (!owned) return false;
    // Never clear a successor's lease, including after a delayed shutdown.
    const decision = await request('/v3/kv/txn', {
      compare: [{ key, result: 'EQUAL', target: 'VALUE', value }],
      success: [{ request_delete_range: { key } }],
    }) as Reply;
    owned = false;
    epoch = undefined;
    return decision.succeeded === true;
  }

  return { acquire, release };
}
