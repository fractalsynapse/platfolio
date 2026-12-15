import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashComposeDefinition } from '../src/app-draft.ts';
import { GithubComposeSourceSchema } from '../src/github-connection.ts';

const source = {
  repository: 'platfolio-fixtures/prepared-images', commit: 'a'.repeat(40), composePath: 'compose.delivery.yaml', tag: '1.0.0-rc.3',
};

test('a tagged Compose revision keeps its saved digest after the repository source is parsed', () => {
  const definition = { filename: source.composePath, text: 'services: {}', effective: 'services: {}', versioned: true as const };
  const input = { ...definition, repositorySource: source };
  const stored = { ...definition, repositorySource: GithubComposeSourceSchema.parse(source) };
  const originalDigest = 'sha256:53729af4c832d81f61a4197ccef560e7e747f3759c63b308d021236759092459';

  assert.equal(hashComposeDefinition(input), originalDigest);
  assert.equal(hashComposeDefinition(stored), originalDigest);
  assert.notEqual(hashComposeDefinition({ ...stored, repositorySource: { ...source, tag: '1.0.0-rc.2' } }), originalDigest);
});

test('a reordered Compose overlay preserves its digest while reversing merge order changes it', () => {
  const definition = { filename: source.composePath, text: 'services: {}', versioned: true as const };
  const first = { filename: 'first.yaml', text: 'services:\n  web: {image: example}\n', digest: 'sha256:' + '1'.repeat(64) };
  const second = { filename: 'second.yaml', text: 'services:\n  web: {image: other}\n', digest: 'sha256:' + '2'.repeat(64) };
  const reordered = { digest: first.digest, filename: first.filename, text: first.text };
  const digest = hashComposeDefinition({ ...definition, overrides: [first, second] });

  assert.equal(hashComposeDefinition({ ...definition, overrides: [reordered, second] }), digest);
  assert.notEqual(hashComposeDefinition({ ...definition, overrides: [second, first] }), digest);
});
