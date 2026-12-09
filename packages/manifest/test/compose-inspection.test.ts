import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectComposeSource, parseCompose } from '../src/index.ts';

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

test('Compose inspection offers TCP targets for hosting while leaving UDP in the source', () => {
  const source = [
    'services:', '  web:', '    build: .',
    '    ports: ["5353:53/udp", "127.0.0.1:8080:80/tcp", { target: 161, protocol: udp }, { target: 9000 }]',
    '    expose: ["5000/udp", "9000/tcp"]', '  worker:', '    build: .', '    expose: ["5000/udp"]',
  ].join('\n');
  const inspected = inspectComposeSource(source);
  assert.deepEqual(inspected.issues, []);
  assert.deepEqual(inspected.services.map(({ name, containerPorts }) => ({ name, containerPorts })), [
    { name: 'web', containerPorts: [80, 9000] }, { name: 'worker', containerPorts: [] },
  ]);
});

test('Compose include blocks planning with an incomplete service list', () => {
  const base = 'services:\n  web:\n    image: nginx@sha256:' + 'a'.repeat(64) + '\n';
  const configuration = { platform: { metadata: { name: 'starter-web', version: '0.1.0',
    title: 'Starter Web', summary: 'Starter Web', kind: 'worker' } } };
  assert.ok(parseCompose('include: []\n' + base, { configuration }).manifest);
  const files = [base, 'include:\n  - path: ./worker.yaml\n'];
  const inspected = inspectComposeSource(files);
  assert.deepEqual(inspected.services.map(({ name }) => name), ['web']);
  assert.deepEqual(inspected.issues.map(({ path, code }) => [path, code]), [['include', 'compose-unsupported']]);
  const planned = parseCompose(files, { configuration });
  assert.equal(planned.manifest, undefined);
  assert.deepEqual(planned.issues, inspected.issues);
});
