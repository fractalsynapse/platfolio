import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:tls';
import test from 'node:test';
import type { ServerConfig } from '../src/runner/config.ts';
import { openIngress } from '../src/runner/ingress.ts';

test('Server ingress replaces a valid certificate on the same local endpoint and retains it after a failed reload', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-ingress-tls-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const domain = 'vpn.example.test';
  const host = 'platfolio-test.' + domain;
  function certificate(serial: number) {
    const cert = join(directory, 'cert-' + serial + '.pem');
    const key = join(directory, 'key-' + serial + '.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
      '-days', '2', '-set_serial', String(serial), '-subj', '/CN=*.vpn.example.test',
      '-addext', 'subjectAltName=DNS:*.vpn.example.test', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    return { certificate: cert, certificateKey: key };
  }
  const first = certificate(1);
  const second = certificate(2);
  let finishRequest = () => {};
  const pendingResponse = new Promise<void>(resolve => { finishRequest = resolve; });
  const upstream = createServer(async (req, res) => {
    if (req.url === '/slow') await pendingResponse;
    res.end('workspace');
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => { finishRequest(); upstream.close(); });
  const initial: ServerConfig = {
    hub: 'https://hub.example.test', api: 'https://hub-api.example.test', teamId: 'runner-fixture',
    jobKey: 'a'.repeat(43), releaseKey: 'b'.repeat(43), domain, listenAddress: '127.0.0.1',
    ownerEmail: 'owner@example.test', ...first,
  };
  const listener = await openIngress(initial, { [host]: (upstream.address() as AddressInfo).port }, 0);
  t.after(() => { listener.close(); });
  async function serial() {
    const socket = connect({ port: listener.port, host: '127.0.0.1', servername: host, rejectUnauthorized: false });
    try {
      await once(socket, 'secureConnect');
      return socket.getPeerCertificate().serialNumber;
    } finally { socket.destroy(); }
  }
  function workspaceResponse(path: string) {
    return new Promise<string>((resolve, reject) => {
      const req = request({ path, port: listener.port, host: '127.0.0.1', servername: host,
        headers: { host }, rejectUnauthorized: false, agent: false }, async res => {
        const chunks: Buffer[] = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve(Buffer.concat(chunks).toString());
      });
      req.once('error', reject);
      req.end();
    });
  }
  assert.equal(await serial(), '01');
  const started = once(upstream, 'request');
  const existingRequest = workspaceResponse('/slow');
  await started;
  assert.equal(await listener.reload({ ...initial, ...second }), true);
  finishRequest();
  assert.equal(await existingRequest, 'workspace');
  assert.equal(await serial(), '02');
  assert.equal(await listener.reload({ ...initial, ...second }), false);
  await assert.rejects(listener.reload({ ...initial, certificate: second.certificate }), /matches the private key/);
  assert.equal(await serial(), '02');
  assert.equal(await workspaceResponse('/'), 'workspace');
});
