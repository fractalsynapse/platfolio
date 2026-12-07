import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

type BrowserRun = (env: NodeJS.ProcessEnv) => Promise<{ stdout: string }>;

export async function verifyOfflineRestore({ workspace, backup, key, point, configuration, project, worker, recoveredOrigin, runBrowser }: {
  workspace: string; backup: string; key: string; point: string; configuration: string; project: string; worker?: string;
  recoveredOrigin: string; runBrowser: BrowserRun;
}) {
  const child = spawn('pnpm', ['exec', 'tsx', 'scripts/spoke-recovery.ts', 'serve', '--workspace', workspace, '--directory', backup,
    '--key', key, '--config', configuration, '--project', project, ...(worker ? ['--worker-state', worker] : []), '--recovered-origin', recoveredOrigin],
  { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const finished = new Promise<void>((resolve) => { child.once('close', () => resolve()); });
  try {
    const { origin, accessCode } = await new Promise<{ origin: string; accessCode: string }>((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => reject(new Error('The offline recovery runner did not open')), 20_000);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('The offline recovery runner exited before sign-in')));
      child.stdout!.on('data', (chunk: Buffer) => {
        output += chunk.toString('utf8');
        if (!output.includes('\n')) return;
        try { resolve(JSON.parse(output.split('\n')[0]!)); }
        catch { reject(new Error('The offline recovery runner returned invalid startup metadata')); }
      });
      void finished.then(() => clearTimeout(timeout));
    });
    assert.match(origin, /^http:\/\/127\.\d+\.\d+\.\d+:\d+$/);
    assert.match(accessCode, /^[a-zA-Z0-9_-]{24}$/);
    const restricted = await fetch(origin + '/points', { redirect: 'manual' });
    assert.equal(restricted.status, 303);
    const wrongOrigin = await fetch(origin + '/owner', { method: 'POST', headers: { Origin: 'http://localhost:4000' } });
    assert.equal(wrongOrigin.status, 403);
    const browser = await runBrowser({
      PLAYWRIGHT_OFFLINE_RESTORE_FIXTURE: '1', PLAYWRIGHT_OFFLINE_RUNNER: origin, PLAYWRIGHT_OFFLINE_RECOVERY_CODE: accessCode,
      PLAYWRIGHT_OFFLINE_BACKUP_MEMBER: join(point, 'vault.enc'), PLAYWRIGHT_OFFLINE_TARGET_CONFIG: configuration,
      PLAYWRIGHT_OFFLINE_TARGET_PROJECT: project, PLAYWRIGHT_OFFLINE_RECOVERED_ORIGIN: recoveredOrigin,
    });
    assert.ok(browser.stdout.includes('1 passed'));
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { /* The process may have exited already. */ }
    }
    await finished;
  }
}
