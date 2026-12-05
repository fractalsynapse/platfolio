import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { buildPlan, enabledEnvironments, parse, serviceEnvironments, stagingHost, validateManifest } from '../src/index.ts';
import type { Manifest } from '../src/index.ts';

const root = path.resolve(new URL('.', import.meta.url).pathname, '../../..');
function load(p: string): Manifest {
  const r = parse(fs.readFileSync(path.join(root, p), 'utf8'));
  assert.equal(r.issues.length, 0, JSON.stringify(r.issues));
  return r.manifest!;
}
const fullStack = load('packages/manifest/test/fixtures/full-stack-manifest.yaml');

test('external services default to production-only, maintained ones to every enabled environment', () => {
  const enabled = enabledEnvironments(fullStack);
  assert.deepEqual(enabled, ['production', 'staging']);
  assert.deepEqual(serviceEnvironments(fullStack.spec.services.keycloak!, enabled), ['production']);
  assert.deepEqual(serviceEnvironments(fullStack.spec.services.web!, enabled), ['production', 'staging']);
});

test('staging hosts are derived, never reused', () => {
  assert.equal(stagingHost('app.example.com', 'staging-'), 'staging-app.example.com');
  assert.equal(stagingHost('*.auth.example.com', 'staging-'), '*.staging-auth.example.com');
});

test('a production-only service has one placement and one custom domain', () => {
  const images = Object.fromEntries(Object.entries(fullStack.spec.services).map(([name, service]) =>
    [name, { image: service.image, digest: `sha256:${createHash('sha256').update(name).digest('hex')}` }]));
  const plan = buildPlan(fullStack, { instanceId: 'placement', teamId: 'team', images });
  const production = plan.environments.find(({ name }) => name === 'production')!;
  const staging = plan.environments.find(({ name }) => name === 'staging')!;
  assert.ok(production.services.some(({ name }) => name === 'keycloak'));
  assert.ok(!staging.services.some(({ name }) => name === 'keycloak'));
  assert.deepEqual(production.domains.filter(({ service }) => service === 'keycloak').map(({ host }) => host), ['auth.example.com']);
  assert.ok(!staging.domains.some(({ service }) => service === 'keycloak'));
});

test('a service may not name an environment the platform does not enable', () => {
  const bad = structuredClone(fullStack) as Manifest;
  bad.spec.services.web!.environments = ['production', 'staging'];
  bad.spec.environments.staging.enabled = false;
  const { issues } = { issues: validateWith(bad) };
  assert.ok(issues.some((i) => i.code === 'environment-not-enabled'), JSON.stringify(issues));
});

test('a staging-only placement is refused', () => {
  const bad = structuredClone(fullStack) as Manifest;
  bad.spec.services.agent!.environments = ['staging'];
  assert.ok(validateWith(bad).some((i) => i.code === 'staging-only-service'));
});

test('host overlap is reported per environment, and same-service overlap stays allowed', () => {
  // The provider rule: a wildcard and a concrete host may not overlap unless both belong to the
  // same service. Assert both halves, and that the report names the environment it was found in.
  const clash = structuredClone(fullStack) as Manifest;
  clash.spec.services.keycloak!.domains = ['*.svc.example.com'];
  clash.spec.services.keycloak!.environments = ['production'];
  clash.spec.services.api!.domains = ['private.svc.example.com'];
  const found = validateWith(clash).filter((i) => i.code === 'wildcard-conflict');
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0]!.message, /in "production"/, found[0]!.message);
  assert.match(found[0]!.message, /keycloak/, 'the message should name the wildcard owner');

  const sameService = structuredClone(fullStack) as Manifest;
  sameService.spec.services.keycloak!.domains = ['*.svc.example.com', 'private.svc.example.com'];
  assert.ok(!validateWith(sameService).some((i) => i.code === 'wildcard-conflict'), JSON.stringify(validateWith(sameService)));
});

/** Validation through the package entry point, so tests exercise the same path the product does. */
function validateWith(m: Manifest) {
  return validateManifest(m);
}
