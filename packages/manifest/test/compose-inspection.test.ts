import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectComposeSource } from '../src/index.ts';

test('Compose inspection reads ports, inputs, and named volumes before a hosted plan exists', () => {
  const source = [
    'services:', '  web:', '    build: .',
    '    ports: ["127.0.0.1:8080:80", { target: 9000, published: "9001" }]',
    '    expose: ["9000/tcp"]', '    environment:', '      - DATABASE_URL=${DATABASE_URL}',
    '      - APP_TOKEN=fixture-value-not-for-projection', '    volumes:',
    '      - { type: volume, source: data, target: /app/data }', '      - ./private:/tmp/private',
    '  gpu:', '    image: example/image:1', '    deploy:', '      resources:',
    '        reservations:', '          devices:', '            - capabilities: [gpu]', 'volumes:', '  data:', '',
  ].join('\r\n');
  const inspected = inspectComposeSource(source);
  assert.deepEqual(inspected.services, [
    { name: 'web', source: 'build', containerPorts: [80, 9000], volumes: ['data'], inputs: ['APP_TOKEN', 'DATABASE_URL'] },
    { name: 'gpu', source: 'image', image: 'example/image:1', containerPorts: [], volumes: [], inputs: [] },
  ]);
  assert.ok(inspected.issues.some(({ path, code }) => path === 'services.gpu.deploy.resources.reservations.devices' && code === 'compose-unsupported'));
  assert.ok(inspected.issues.some(({ path, code }) => path === 'services.web.volumes.1' && code === 'compose-bind-mount'));
  assert.doesNotMatch(JSON.stringify(inspected), /fixture-value-not-for-projection|\/tmp\/private/);
});

test('Compose inspection uses the same overlay semantics as hosting and omits malformed source excerpts', () => {
  const base = 'services:\n  web:\n    image: example/web:1\n    ports: ["80"]\n';
  const override = 'services:\n  web:\n    ports: ["8010:8080"]\n';
  assert.deepEqual(inspectComposeSource([base, override]).services[0]?.containerPorts, [8080]);
  const broken = inspectComposeSource('services: { secret-looking-marker: [' + '\n');
  assert.equal(broken.issues[0]?.code, 'compose-yaml');
  assert.doesNotMatch(JSON.stringify(broken), /secret-looking-marker/);
});
