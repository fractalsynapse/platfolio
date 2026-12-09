import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { operationQueue } from '../src/operation-queue.ts';

test('one operation error leaves later work runnable and preserves the failed entry for reconciliation', async () => {
  const pending = ['first-app', 'second-app'];
  const completed: string[] = [];
  let available = false;
  let errors = 0;
  const queue = operationQueue({
    pending: async () => pending.filter((entry) => !completed.includes(entry)),
    async run(entry) {
      if (entry === 'first-app' && !available) throw new Error('temporary reconciliation error');
      completed.push(entry);
    },
    reportFailure: () => { errors++; },
  });

  try {
    queue.kick();
    await setImmediate();
    assert.deepEqual(completed, ['second-app']);
    assert.equal(errors, 1);

    available = true;
    queue.kick();
    await setImmediate();
    assert.deepEqual(completed, ['second-app', 'first-app']);
    assert.equal(errors, 1);
  } finally {
    await queue.close();
  }
});
