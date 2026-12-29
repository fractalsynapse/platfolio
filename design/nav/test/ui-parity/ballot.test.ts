import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';
import { initialControls } from '../../../fixtures/runtime/controls.ts';
import { settledInputs } from './ready.ts';

test('ballot focus scrolls to the team editor link after pending layout resources finish', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 768, height: 950 } });
    const path = '/proposals/guided-custom-domains?ballot=edit';
    const init = initialControls('', 'priorities-edit', path);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'image') {
        await pending;
        return route.fulfill({ contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1200"/>' });
      }
      return route.fulfill({ contentType: 'text/html', body:
        '<!doctype html><script>window.__name=f=>f;' + init + '</script>' +
        '<main style="overflow:auto;height:600px;overflow-anchor:none"><img src="/pending" style="display:block">' +
        '<a href="/dashboard/teams/harbor-studio/projects/platfolio/priorities">Team priorities</a></main>' });
    });
    await page.goto('http://127.0.0.1' + path, { waitUntil: 'domcontentloaded' });
    release();
    await page.waitForLoadState('load');
    await settledInputs(page, 'priorities-edit');
    assert.ok(await page.locator('a').evaluate((input) => {
      const rect = input.getBoundingClientRect();
      return input === document.activeElement && rect.bottom <= input.parentElement!.getBoundingClientRect().bottom;
    }), 'Approved entry must expose the focused team editor link after layout');
  } finally {
    await browser.close();
  }
});

test('the migration preserves every reviewed source, old action and authorized team destination', async () => {
  const { ballotMigrations, approvedMigration } = await import('../../../viewer/catalog/ballot-migrations.ts');
  const { catalog } = await import('../../../viewer/catalog/index.ts');
  const { accepted } = await import('./readiness.ts');
  assert.equal(ballotMigrations.size,7);
  for(const [id,expected] of ballotMigrations) {
    const action=catalog.screens[id]!.actions!.find(a=>a.teamBallot)!;
    assert.ok(approvedMigration(id,action,expected.migratedFrom));
    assert.ok(!approvedMigration('wrong-source',action,expected.migratedFrom));
    assert.ok(!approvedMigration(id,{...action,destination:expected.migratedFrom.destination},expected.migratedFrom));
    assert.ok(!approvedMigration(id,action,{...expected.migratedFrom,kind:'open'}));
    const reached={status:'reached'};
    const result={web:reached,design:reached,differences:0,passed:true,
      visited:['dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-3749e2d8',
        ...(action.teamBallot==='save'?['team-ballot-readback']:[])]};
    const trace=[...(action.teamBallot==='save'?['PUT setTeamBallot 200 allocations,periodId,shortlistChanges ']:[]),
      'GET getTeamBallot 200  ','GET getTeamBallot 200  '];
    const edge={action,errors:[],result,contracts:{web:trace,design:trace}};
    assert.ok(accepted(edge));
    assert.ok(!accepted({...edge,contracts:{web:trace,design:trace.slice(1)}}));
    assert.ok(!accepted({...edge,contracts:{web:['POST personalVote 200  ',...trace],design:trace}}));
    assert.ok(!accepted({...edge,result:{...result,visited:[]}}));
  }
});
