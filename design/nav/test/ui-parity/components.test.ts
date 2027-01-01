import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareComponents, componentCell } from './components.ts';
test('component coverage requires both applications, states, region, count and exact viewport', () => {
  const web = { controls: { 'main/button enabled': 2 }, regions: ['main'], problems: [] };
  const design = { ...web, controls: { 'main/button disabled': 1 } };
  const actual = componentCell({ web, design });
  const expected = componentCell({ web, design: web });
  assert.deepEqual(compareComponents({ tablet: expected }, { tablet: expected }), {});
  assert.deepEqual(compareComponents({ tablet: expected }, { tablet: actual }), {
    tablet: { missing: ['design main/button enabled ×2'], extra: ['design main/button disabled ×1'] },
  });
  assert.equal(Object.keys(compareComponents({ tablet: expected }, { desktop: expected })).length, 2);
});
