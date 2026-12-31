import assert from 'node:assert/strict';
import test from 'node:test';
import {teamEvents} from '../../../fixtures/operations/team-events.ts';
import {catalog} from '../../../viewer/catalog/index.ts';
import {disclosureMatches} from './sandbox.ts';

test('identical owner disclosures still require the selected provider and both exact reference matches',()=>{
  const providers=['sandbox-runner','sandbox-railway'] as const;
  const pair=providers.map(event=>catalog.screens[teamEvents[event][0]]!.actions!.find(a=>a.discloseOwner===event)!.destination);
  for (const [index,event] of providers.entries()) {
    assert.ok(disclosureMatches(event,pair[index]!,pair));
    assert.ok(!disclosureMatches(event,pair[1-index]!,pair));
    assert.ok(!disclosureMatches(event,pair[index]!,[pair[index]!]));
    assert.ok(!disclosureMatches(event,pair[index]!,[...pair,'extra']));
  }
});
