import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ServerConnection, ServerRunner } from './index.ts';

const exec = promisify(execFile);
const keyKinds = new Set(['ssh-ed25519', 'ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521', 'ssh-rsa']);

interface SshOptions {
  /** Resolve the credential only for this authorized host, port, user, and credential reference. */
  key(target: ServerConnection): Promise<string>;
}

function publicKey(fingerprint: string, input: string) {
  for (const line of input.split('\n')) {
    const [, type, key] = line.trim().split(/\s+/);
    if (!type || !keyKinds.has(type) || !key || !/^[A-Za-z0-9+/]+={0,2}$/.test(key)) continue;
    const digest = createHash('sha256').update(Buffer.from(key, 'base64')).digest('base64').replace(/=+$/, '');
    if ('SHA256:' + digest === fingerprint) return { type, key };
  }
  throw new Error('The SSH host did not present its pinned key');
}

export function openSshServerRunner(options: SshOptions): ServerRunner {
  async function observe(target: ServerConnection) {
    const scan = await exec('ssh-keyscan', ['-T', '5', '-p', String(target.port), target.host], {
      timeout: 7_000, maxBuffer: 65_536,
    });
    return publicKey(target.hostKeyFingerprint, scan.stdout);
  }
  return {
    async hostKey(target) { await observe(target); return target.hostKeyFingerprint; },
    async invoke(target, command, deployment, payload) {
      const host = await observe(target);
      const key = await options.key(target);
      if (!/^-----BEGIN (?:OPENSSH|RSA|EC) PRIVATE KEY-----\r?\n/.test(key) || key.length > 32_768) {
        throw new Error('The Vault credential is not a supported SSH private key');
      }
      const directory = await mkdtemp(join(tmpdir(), 'platfolio-ssh-'));
      const knownHosts = join(directory, 'known_hosts');
      const identity = join(directory, 'identity');
      try {
        const hostAlias = target.port === 22 ? target.host : '[' + target.host + ']:' + target.port;
        await Promise.all([
          writeFile(knownHosts, hostAlias + ' ' + host.type + ' ' + host.key + '\n', { flag: 'wx', mode: 0o600 }),
          writeFile(identity, key.endsWith('\n') ? key : key + '\n', { flag: 'wx', mode: 0o600 }),
        ]);
        const child = spawn('ssh', [
          '-T', '-F', '/dev/null', '-p', String(target.port), '-l', target.user, '-i', identity,
          '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes',
          '-o', 'UserKnownHostsFile=' + knownHosts, '-o', 'GlobalKnownHostsFile=/dev/null',
          '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=2',
          target.host, 'platfolio-compose-agent',
        ], { stdio: ['pipe', 'pipe', 'ignore'], signal: AbortSignal.timeout(240_000) });
        const result = await new Promise<Buffer>((resolve, reject) => {
          const chunks: Buffer[] = [];
          let size = 0;
          const fail = () => reject(new Error('The SSH server could not complete the Compose request'));
          child.once('error', fail);
          child.stdin.once('error', fail);
          child.stdout.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size <= 256 * 1024) chunks.push(chunk);
            else { child.kill('SIGTERM'); fail(); }
          });
          child.once('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : fail());
          child.stdin.end(JSON.stringify({ command, deployment, ...(payload ? { payload } : {}) }) + '\n');
        });
        return JSON.parse(result.toString('utf8')) as unknown;
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
