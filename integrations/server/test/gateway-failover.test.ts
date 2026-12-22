import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gatewayQuorumMembership } from '../src/runner/gateway-quorum.ts';
import { gatewayLease, releaseLegacyGatewayEpoch } from '../src/runner/gateway-lease.ts';
import { renderGatewayVrrp } from '../src/runner/gateway-vrrp.ts';
import { ingressInterface } from '../src/runner/ingress-network.ts';
import { sameIngressSubnet } from '../src/fleet/workspace-ingress.ts';
import { renderProxyConfiguration, type WorkspaceProxy } from '../src/runner/compose-proxy.ts';

test('three gateway candidates use only the verified shared LAN for VRRP', () => {
  const lan = { name: 'lan0', address: '10.21.0.5', prefixLength: 24 };
  const observation = { address: lan.address, family: 'IPv4' as const, internal: false,
    cidr: '10.21.0.5/24', mac: '02:00:00:00:00:01', netmask: '255.255.255.0' };
  assert.deepEqual(ingressInterface(lan.address, { lan0: [observation] }), lan);
  assert.equal(ingressInterface(lan.address, { lan0: [observation], alias: [observation] }), undefined);
  assert.equal(sameIngressSubnet(lan.address, '10.21.0.99', 24), true);
  assert.equal(sameIngressSubnet(lan.address, '10.22.0.99', 24), false);
  assert.equal(sameIngressSubnet(lan.address, '10.21.0.255', 24), false);

  const plan = { directory: '/var/lib/platfolio-server-engine/vrrp', network: lan, address: '10.21.0.99',
    peers: ['10.21.0.6', '10.21.0.7'], router: 62, priority: 150 };
  const rendered = renderGatewayVrrp(plan);
  assert.match(rendered, /check_unicast_src/);
  assert.match(rendered, /nopreempt/);
  assert.match(rendered, /no_virtual_ipaddress/);
  assert.doesNotMatch(rendered, /10\.21\.0\.99/);
  assert.match(renderGatewayVrrp({ ...plan, peers: ['10.21.0.6'] }), /unicast_peer \{\n    10\.21\.0\.6\n/);
  assert.throws(() => renderGatewayVrrp({ ...plan, peers: [] }));
  assert.throws(() => renderGatewayVrrp({ ...plan, peers: ['10.21.0.6', '10.22.0.7'] }));
  assert.throws(() => renderGatewayVrrp({ ...plan, network: { ...lan, name: 'lan0\nnotify' } }));
});

test('a retained Raft membership must match all three reviewed bindings and LAN addresses', () => {
  const floating = { address: '10.21.0.99', prefixLength: 24, members:
    ['a', 'b', 'c'].map(runnerId => ({ runnerId, bindingRevision: 1 })) };
  const cluster = 'a=https://10.21.0.5:42380,b=https://10.21.0.6:42380,c=https://10.21.0.7:42380';
  assert.deepEqual(gatewayQuorumMembership(floating, cluster)?.map(member => member.address),
    ['10.21.0.5', '10.21.0.6', '10.21.0.7']);
  assert.equal(gatewayQuorumMembership(floating, cluster.split(',').slice(0, 2).join(',')), undefined);
  assert.equal(gatewayQuorumMembership(floating, cluster.replace('c=', 'd=')), undefined);
  assert.equal(gatewayQuorumMembership(floating, cluster.replace('0.7', '0.5')), undefined);
  assert.equal(gatewayQuorumMembership(floating, cluster.replace('0.7', '0.99')), undefined);
  assert.equal(gatewayQuorumMembership(floating, cluster.replace('0.7', '1.7')), undefined);
});

test('a rival cannot enter the gateway epoch before the preceding lease expires', async () => {
  let clock = 0, sequence = 0, revision = 0, reachable = true;
  const grants = new Map<string, number>();
  let active: { value: string; expires: number; created: number } | undefined;
  function rpc(path: string, body: object) {
    if (!reachable) return Promise.reject(new Error('quorum unavailable'));
    if (path === '/v3/lease/grant') {
      const ID = String(++sequence);
      grants.set(ID, clock + 15_000);
      return Promise.resolve({ ID, TTL: '15' });
    }
    if (active && active.expires <= clock) active = undefined;
    const { compare: [predicate], success: [action] } = body as {
      compare: [{ target: 'VALUE' | 'VERSION' | 'CREATE'; value?: string; create_revision?: string }];
      success: [{ request_put?: { value: string; lease: string }; request_delete_range?: object }];
    };
    const succeeds = predicate.target === 'VALUE' ? active?.value === predicate.value
      : predicate.target === 'CREATE' ? active?.created === Number(predicate.create_revision) : !active;
    if (succeeds && action.request_put) {
      active = { value: action.request_put.value, expires: grants.get(action.request_put.lease)!, created: active?.created ?? revision + 1 };
    }
    if (succeeds && action.request_delete_range) active = undefined;
    return Promise.resolve({ succeeded: succeeds, header: { revision: String(++revision) } });
  }
  const first = gatewayLease(rpc, () => clock);
  const second = gatewayLease(rpc, () => clock);
  const firstGrant = await first.acquire();
  assert.deepEqual(firstGrant, { deadline: 9000, epoch: 1 });
  assert.equal(await second.acquire(), undefined);
  clock = 1000;
  assert.equal((await first.acquire())?.epoch, firstGrant.epoch);
  reachable = false;
  await assert.rejects(first.acquire(), /quorum unavailable/);
  reachable = true;
  clock = 2000;
  assert.equal((await first.acquire())?.epoch, firstGrant.epoch);
  clock = 16_999;
  assert.equal(await second.acquire(), undefined);
  clock = 17_000;
  const moved = await second.acquire();
  assert.ok(moved && moved.epoch > firstGrant.epoch);
  await first.release();
  await releaseLegacyGatewayEpoch(rpc, firstGrant.epoch);
  assert.equal(await first.acquire(), undefined, 'A shutting-down predecessor must leave the new owner fenced.');
  await second.release();
  const next = await first.acquire();
  assert.ok(next, 'The successor can acquire without waiting for expiration after a verified handoff.');
  const replacement = gatewayLease(rpc, () => clock);
  assert.equal((await replacement.acquire(next.epoch))?.epoch, next.epoch);
  assert.equal(await first.release(), false, 'The old process cannot remove the transferred lease.');
  assert.equal(await second.acquire(), undefined, 'A local transfer leaves the address fenced against other hosts.');
  await releaseLegacyGatewayEpoch(rpc, next.epoch);
  assert.ok(await second.acquire(), 'An exact legacy ownership epoch can also be retired once its address is gone.');
});

test('Caddy binds the VIP only when a reviewed gateway has a verified wildcard', () => {
  const render = (workspace: WorkspaceProxy) => renderProxyConfiguration('10.21.0.5', 443, 'cp1.example.test', [], '1'.repeat(64), undefined, workspace);
  const workspace = { domain: 'fleet.example.test', role: 'gateway' as const, certificateId: '2'.repeat(64) };
  assert.deepEqual(render(workspace).apps.http.servers.fleet.listen, ['10.21.0.5:443']);
  const candidate = render({ ...workspace, virtualAddress: '10.21.0.99' });
  assert.deepEqual(candidate.apps.http.servers.fleet.listen, ['10.21.0.5:443', '10.21.0.99:443']);
  assert.throws(() => render({ ...workspace, role: 'backend', virtualAddress: '10.21.0.99' }));
  assert.throws(() => render({ ...workspace, virtualAddress: '8.8.8.8' }));
});
