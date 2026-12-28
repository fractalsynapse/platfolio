import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

export async function issuer() {
  const scratch = mkdtempSync(join(tmpdir(), 'platfolio-theme-'));
  let id = '';
  function stop() {
    if (!id) return;
    execFileSync('docker', ['rm', '-f', id], { stdio: 'ignore' });
    id = '';
  }
  try {
    id = execFileSync('bash', ['design/nav/test/issuer/start.sh', scratch], { encoding: 'utf8' }).trim();
    const host = execFileSync('docker', ['port', id, '8080/tcp'], { encoding: 'utf8' }).trim();
    if (!/^127\.0\.0\.1:\d+$/.test(host)) throw Error('Expected an isolated loopback issuer');
    const origin = 'http://' + host;
    const close = () => {
      stop();
      rmSync(scratch, { recursive: true, force: true });
    };
    process.once('exit', close);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1));
    // A cold realm import can still be migrating its schema after one minute
    // on a busy builder. Gate on the actual rendered challenge, with a deadline.
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      const response = await fetch(origin + '/realms/platfolio/design/login', {
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      }).catch(() => null);
      if (response?.ok && (await response.text()).includes('id="kc-form-login"')) return { origin, close };
      await pause(500);
    }
    throw Error('Keycloak failed to render the Platfolio login theme');
  } catch (e) {
    stop();
    rmSync(scratch, { recursive: true, force: true });
    throw e;
  }
}
