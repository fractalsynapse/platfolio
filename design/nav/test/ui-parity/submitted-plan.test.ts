import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesSubmittedPlan } from '../../../../apps/web/src/server/decision.ts';
import { world } from '../../../fixtures/entities/world.ts';

test('a submitted plan requires the same immutable record and exact operation scope', () => {
  const { change } = world('job-bind-northline-workbench-staging', 'http://127.0.0.1');
  assert.ok(change?.operation);
  const { plan, operation } = change;
  assert.ok(matchesSubmittedPlan(plan, operation));
  for (const key of ['id', 'planId', 'action'])
    assert.ok(!matchesSubmittedPlan(plan, { ...operation, [key]: 'another' }), key);
  for (const key of ['installationId', 'teamId', 'appId', 'environment', 'spokeId'])
    assert.ok(
      !matchesSubmittedPlan(plan, { ...operation, scope: { ...operation.scope, [key]: 'another' } }),
      key,
    );
});

import { chromium } from '@playwright/test';
import { transition } from './transitions.ts';
import { catalog } from '../../../viewer/catalog/index.ts';

test('an identical recorded plan heading in both apps cannot hide the wrong digest', async () => {
  const screen = catalog.screens['dashboard-operations-bind-northline-workbench-staging-b7380a56']!;
  const action = screen.actions!.find((a) => a.label === 'View plan')!;
  const path = catalog.screens[action.destination]!.url!;
  const id = path.split('/').pop()!;
  const browser = await chromium.launch();
  const prefix = '/preview/test/receipt';
  try {
    const pages = await Promise.all(
      ['', prefix].map(async (base) => {
        const p = await browser.newPage();
        await p.addInitScript('window.__name = fn => fn');
        await p.route('**/*', (route) =>
          route.fulfill({
            contentType: 'text/html',
            body: route.request().url().endsWith(path)
              ? '<main><h1>Recorded plan</h1><dl><dd><code>' +
                id +
                '</code></dd><dd><code>wrong</code></dd></dl><section class="workspace-block"><ul><li>Reviewed change</li></ul></section><a href="' +
                screen.url +
                '">View operation</a></main>'
              : '<main><h1>Operation</h1><a href="' + base + path + '">View plan</a></main>',
          }),
        );
        await p.goto('http://127.0.0.1' + base + screen.url);
        return p;
      }),
    );
    const result = await transition(pages[0]!, pages[1]!, prefix, action, {
      id,
      operationId: id,
      digest: 'expected',
      changes: ['Reviewed change'],
    });
    assert.equal(result.web.status, 'invalid submitted plan');
    assert.equal(result.design.status, 'invalid submitted plan');
    assert.equal(result.passed, false);
  } finally {
    await browser.close();
  }
});
