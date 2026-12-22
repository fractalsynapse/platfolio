import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { isIP } from 'node:net';
import { basename, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { r2Origin } from '../../../packages/deployments/src/artifacts/r2-read.ts';

const exec = promisify(execFile);
const host = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,62}$/);
const libvirtName = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,62}$/);
export const libvirtFixture = z.strictObject({
  directory: z.string(),
  network: libvirtName,
  connect: z.enum(['qemu:///system', 'qemu:///session']),
  address: z.string().refine(value => isIP(value) === 4),
  apiPort: z.number().int().min(1024).max(65535),
  zone: z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/),
  vip: z.string().refine(value => isIP(value) === 4),
  workspaceName: z.string().regex(/^[a-z][a-z0-9-]{0,37}[a-z0-9]$/),
  workspaceRunner: host,
  inventory: z.string(),
  privateCandidateBase: z.url().refine(value => {
    const url = new URL(value);
    return r2Origin.test(url.origin) && url.pathname.endsWith('/') && url.href === url.origin + url.pathname;
  }).optional(),
});
export const libvirtNode = z.strictObject({
  domain: libvirtName, hostname: host, disk: z.string(),
  target: z.enum(['debian-x86_64', 'debian-arm64', 'rhel-x86_64', 'rhel-arm64']),
  address: z.string().refine(value => isIP(value) === 4),
});
export type LibvirtNode = z.infer<typeof libvirtNode>;
export type LibvirtFixture = z.infer<typeof libvirtFixture>;

export function localGuests(fixture: LibvirtFixture, nodes: LibvirtNode[]) {
  const virsh = async (...args: string[]) =>
    (await exec('virsh', ['--connect', fixture.connect, ...args], { timeout: 30_000, maxBuffer: 1024 * 1024 })).stdout.trim();
  const agent = async (node: LibvirtNode, execute: string, data: object = {}) => {
    const output = await virsh('qemu-agent-command', node.domain, JSON.stringify({ execute, arguments: data }), '--timeout', '15');
    return JSON.parse(output).return;
  };

  async function check(node: LibvirtNode) {
    const directory = await realpath(fixture.directory);
    const disk = await realpath(node.disk);
    assert.ok(disk.startsWith(directory + sep), 'A disposable VM disk must be inside the rehearsal directory');
    assert.equal(basename(directory), fixture.network);
    assert.ok(node.domain.startsWith(fixture.network + '-'), 'The VM name is outside the disposable network');
    const xml = await virsh('dumpxml', node.domain);
    assert.ok(xml.includes("file='" + disk + "'") && xml.includes("network='" + fixture.network + "'"),
      'The named VM is not bound to the reviewed disposable disk and network');
    const interfaces = await agent(node, 'guest-network-get-interfaces') as { 'name': string; 'ip-addresses'?: { 'ip-address': string }[] }[];
    assert.ok(interfaces.some(nic => nic['ip-addresses']?.some(entry => entry['ip-address'] === node.address)),
      'The guest agent did not confirm the reviewed disposable address');
  }

  async function command(node: LibvirtNode, path: string, arg: string[] = [], timeoutMs = 180_000) {
    assert.ok(nodes.includes(node), 'Unknown disposable VM');
    const launched = await agent(node, 'guest-exec', { path, arg, 'capture-output': true }) as { pid: number };
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const state = await agent(node, 'guest-exec-status', { pid: launched.pid }) as {
        exited: boolean; exitcode?: number; 'out-data'?: string; 'err-data'?: string;
      };
      if (state.exited) return { code: state.exitcode ?? 255, stdout: Buffer.from(state['out-data'] ?? '', 'base64').toString(),
        stderr: Buffer.from(state['err-data'] ?? '', 'base64').toString() };
      await delay(500);
    }
    throw new Error('Guest command timed out on ' + node.hostname);
  }
  async function requireCommand(node: LibvirtNode, path: string, args: string[], timeoutMs?: number) {
    const result = await command(node, path, args, timeoutMs);
    if (result.code !== 0) throw new Error(`${node.hostname} ${path} exited with code ${result.code}`);
    return result.stdout;
  }
  async function copy(node: LibvirtNode, from: string, to: string, mode: '0600' | '0644') {
    const target = resolve(to);
    assert.ok(target.startsWith('/etc/platfolio-server-runner/') || target.startsWith('/usr/local/share/ca-certificates/') ||
      target.startsWith('/run/platfolio-rehearsal/') || target.startsWith('/etc/systemd/system/platfolio-server-'));
    await requireCommand(node, '/bin/sh', ['-eu', '-c', 'umask 077; mkdir -p "$(dirname "$1")"; printf %s "$2" | base64 -d > "$1"; chmod "$3" "$1"',
      'install-fixture', target, (await readFile(from)).toString('base64'), mode]);
  }
  async function pauseProxy(node: LibvirtNode) {
    const found = (await requireCommand(node, '/usr/bin/docker', ['ps', '-q',
      '--filter', 'label=com.docker.compose.project=platfolio-server-ingress', '--filter', 'label=com.docker.compose.service=proxy',
      '--filter', 'status=running'])).trim();
    assert.match(found, /^[a-f0-9]{12,64}$/, 'Expected one disposable gateway proxy');
    await requireCommand(node, '/usr/bin/docker', ['pause', found]);
    return found;
  }
  return { check, command, requireCommand, copy, pauseProxy };
}
