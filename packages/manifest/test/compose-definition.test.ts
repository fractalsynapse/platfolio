import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from 'yaml';
import { composeDefinition, composeHostMounts } from '../src/index.ts';

test('Compose definitions retain overlay order, choose profiles and refuse ambiguous merges', () => {
  const base = 'services:\n  web: { build: { context: .. }, environment: { APP: original } }\n  debug: { image: busybox, profiles: [debug] }\n';
  const override = 'services:\n  web: { environment: { APP: staging, CACHE: enabled } }\n';
  const result = composeDefinition([base, override], 'services/compose.yaml', [], true);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.availableProfiles, ['debug']);
  assert.deepEqual(parse(result.text), { services: { web: { build: { context: '..' }, environment: { APP: 'staging', CACHE: 'enabled' } } } });
  assert.ok(parse(composeDefinition([base, override], 'services/compose.yaml', ['debug'], true).text).services.debug);
  const traversal = composeDefinition([base], 'compose.yaml', [], true);
  assert.equal(traversal.issues[0]?.path, 'services.web.build');
  const reset = composeDefinition([base, 'services:\n  web: { build: !reset null }\n'], 'services/compose.yaml', [], true);
  assert.equal(reset.issues[0]?.path, 'file[1]');
});

test('reviewed bind choices replace only the selected container mount and preserve source', () => {
  const raw = 'services:\n  web:\n    volumes: [./src:/app, ./data:/data, cache:/cache]\nvolumes: { cache: {} }\n';
  const transformed = composeHostMounts(raw, [{ service: 'web', bindMounts: [
    { target: '/app', action: 'omit' }, { target: '/data', action: 'named_volume', volume: 'data' },
  ] }]);
  assert.deepEqual(transformed.issues, []);
  assert.deepEqual(parse(transformed.text), {
    services: { web: { volumes: [{ type: 'volume', source: 'data', target: '/data' }, 'cache:/cache'] } },
    volumes: { cache: {}, data: {} },
  });
  assert.equal(composeHostMounts(raw, []).text, raw);
  assert.equal(composeHostMounts(raw, [{ service: 'web', bindMounts: [{ target: '/cache', action: 'omit' }] }]).issues[0]?.path, 'services.web.bindMounts');
});
