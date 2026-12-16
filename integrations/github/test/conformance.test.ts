import assert from 'node:assert/strict';
import test from 'node:test';
import integration from '../src/index.ts';
import { GithubAppProvider } from '../../../packages/contracts/src/scm-github.ts';
import { githubActionsIdentity } from '../../../apps/control-plane/src/github-actions-identity.ts';

test('binds GitHub App and Actions identity and restricts registry selection to GHCR repository paths', () => {
  const adapters = integration();
  assert.ok(adapters['source-control'].registration() instanceof GithubAppProvider);
  assert.equal(adapters['workload-identity'].verifier, githubActionsIdentity);
  assert.throws(() => adapters.registry.pull('https://untrusted.example.com/repo'), /exact GHCR repository/);
  assert.throws(() => adapters.registry.pull('organization/repo:latest'), /exact GHCR repository/);
});
