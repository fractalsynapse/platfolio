import assert from 'node:assert/strict';
import test from 'node:test';
import integration from '../src/index.ts';

test('does not start a Codex session when an invocation has already been aborted', async () => {
  const worker = integration()['agent-runtime'].connectWorker({ executable: '/unconfigured', home: '/', cwd: '/' });
  const reason = new Error('run cancelled');
  await assert.rejects(worker.runtime.run('Prepare a reply', [], AbortSignal.abort(reason)), error => error === reason);
  await worker.close();
});
