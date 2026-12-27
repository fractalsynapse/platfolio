import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { components } from '@platfolio/api-contract/product-types';
import { hostingForm } from '@platfolio/ui/components/deployment/hosting-form.ts';

const volume = { volume: 'assets', storage: 'existing' as const, resourceId: 'owned-fixture-volume' };
const saved: components['schemas']['HostingMappings'] = {
  definitionDigest: 'sha256:' + 'ab'.repeat(32), connectionId: 'railway', services: [{
    service: 'web', runtime: 'container', exposure: 'https', containerPort: 8080, inputs: [], volumes: [volume],
  }],
};
const definition: components['schemas']['AppDeploymentDefinition'] = {
  definitionDigest: saved.definitionDigest, sourceKind: 'compose', issues: [],
  services: [{ name: 'web', source: 'image', containerPorts: [8080], volumes: ['assets'], inputs: [] }],
};

function form(choice: string) {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    definitionDigest: saved.definitionDigest, connectionId: 'railway',
    '0-runtime': 'container', '0-exposure': 'private', '0-volume-0': choice,
  })) data.set(name, value);
  return data;
}

test('hosting settings keep the saved disk using the server-side mapping', () => {
  const submit = form('existing');
  submit.set('0-volume-0-resourceId', 'other-disk');
  assert.deepEqual(hostingForm(submit, definition, saved)?.services[0], {
    service: 'web', runtime: 'container', exposure: 'private', inputs: [], volumes: [volume],
  });
});

test('a form can request new storage but cannot claim an unsaved existing disk', () => {
  assert.deepEqual(hostingForm(form('new'), definition, saved)?.services[0]?.volumes, [{ volume: 'assets', storage: 'new' }]);
  assert.equal(hostingForm(form('existing'), definition, { ...saved, services: [] }), undefined);
  assert.equal(hostingForm(form('other-disk'), definition, saved), undefined);
  assert.equal(hostingForm(form(''), definition, saved), undefined);
});
