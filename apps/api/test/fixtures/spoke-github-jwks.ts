import assert from 'node:assert/strict';

assert.equal(new URL(process.env.PLATFOLIO_API_ORIGIN!).hostname, '127.0.0.1');
const fixture = JSON.parse(process.env.PLATFOLIO_TEST_BUILD_JWK!);
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => (input instanceof Request ? input.url : String(input)) ===
  'https://token.actions.githubusercontent.com/.well-known/jwks'
  ? Response.json({ keys: [fixture] }) : original(input, init);
