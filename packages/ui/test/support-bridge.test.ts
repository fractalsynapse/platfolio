import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFeedbackMessage, sendFeedbackMessage, supportFrameUrl } from '../src/support/bridge.ts';

test('feedback bridge accepts only typed transient messages and safe page paths', () => {
  const ready = { type: 'platfolio-feedback:ready' };
  assert.deepEqual(parseFeedbackMessage(ready), ready);
  assert.equal(parseFeedbackMessage({ ...ready, password: 'irrelevant' }), undefined);
  assert.equal(parseFeedbackMessage({ type: 'platfolio-feedback:handoff', code: 'short' }), undefined);
  assert.equal(parseFeedbackMessage({ type: 'platfolio-feedback:host', path: '/dashboard?token=private', capture: true }), undefined);
  assert.equal(parseFeedbackMessage({ type: 'platfolio-feedback:preview', preview: new Blob(['html'], { type: 'text/html' }) }), undefined);
  const image = new Blob([], { type: 'image/png' });
  assert.deepEqual(parseFeedbackMessage({ type: 'platfolio-feedback:preview', preview: image }),
    { type: 'platfolio-feedback:preview', preview: image });
});

test('feedback sender avoids wildcard origins and constructs a credential-free iframe URL', () => {
  const sent: unknown[] = [];
  const target = { postMessage: (data: unknown, origin: string) => sent.push({ data, origin }) };
  const data = { type: 'platfolio-feedback:ready' } as const;
  sendFeedbackMessage(target, '*', data);
  sendFeedbackMessage(target, 'https://parent.example.test/other', data);
  sendFeedbackMessage(target, 'https://parent.example.test', data);
  assert.deepEqual(sent, [{ data, origin: 'https://parent.example.test' }]);
  const frame = new URL(supportFrameUrl('https://spoke.example.test', 'https://parent.example.test'));
  assert.equal(frame.origin, 'https://spoke.example.test');
  assert.equal(frame.pathname, '/support/');
  assert.deepEqual([...frame.searchParams.entries()], [['host', 'https://parent.example.test']]);
});
