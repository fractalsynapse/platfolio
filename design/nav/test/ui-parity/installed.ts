import type { Page } from '@playwright/test';
import type { World } from '../../../fixtures/entities/world.ts';

// Navigation to Installed must keep the current team's pins. The same route
// also hosts management disclosures, disabled pins and staging candidates.
export async function installed(page: Page, w: World, path: string, role: 'hub'|'spoke') {
  const { teamId, pins, candidates } = w.store;
  const team = w.teams.find(t => t.id === teamId);
  if (!team || w.installation.role !== role || team.role !== 'owner') return 'installation or owner';
  const base = '/dashboard/teams/' + team.slug + '/marketplace';
  if (path !== base + '?view=installed') return 'team address';
  const main = page.locator('main');
  const tab = main.getByRole('navigation',{name:'Marketplace sections', exact:true})
    .getByRole('link',{name:'Installed',exact:true});
  const section = main.getByRole('region',{name:'Installed integrations',exact:true});
  if (!(await tab.isVisible()) || await tab.getAttribute('aria-current') !== 'page' ||
      await tab.getAttribute('href') !== path || !(await section.isVisible()) ||
      await main.getByRole('alert').count() || await section.locator('details[open]').count())
    return 'active installation view';
  const add = main.getByRole('link',{name:'Add from npm', exact:true});
  if (role === 'spoke' ? !(await add.isVisible()) || await add.getAttribute('href') !== base+'?view=integrations&add=1'
                      : await add.count()) return 'package installation capability';
  const rows = section.locator(':scope > ul').first().locator(':scope > li');
  const builds = section.locator(':scope > ul').nth(1).locator(':scope > li');
  if (await builds.count() !== candidates.length ||
      await section.getByRole('heading',{name:'Staging candidates'}).count() !== Number(candidates.length>0))
    return 'candidate count';
  for (const [i,record] of candidates.entries()) {
    const row = builds.nth(i);
    const delivery = record.delivery;
    if (!delivery || !['verified','blocked'].includes(delivery.state) ||
        !(await row.getByText(record.package+'@'+record.version,{exact:true}).isVisible()) ||
        !(await row.getByText(record.candidate.commit.slice(0,12),{exact:true}).isVisible()) ||
        !(await row.getByText(delivery.state==='verified'?'Staging delivery verified':'Staging delivery paused',{exact:true}).isVisible()) ||
        !(await row.locator('a[href="/dashboard/operations/'+delivery.operationId+'"]').isVisible()))
      return 'staging delivery';
    if (delivery.state==='blocked' ? !delivery.firstBlocker ||
        !(await row.getByText(delivery.firstBlocker.message,{exact:true}).isVisible())
        : !!(await row.getByRole('status').count())) return 'delivery blocker';
  }
  if (await rows.count() !== pins.length) return 'pin count';
  if (!pins.length) {
    const browse = section.getByRole('link',{name:'Browse integrations',exact:true});
    return (await section.getByText(/^No integrations are installed\. Browse integrations$/).isVisible()) &&
       await browse.isVisible() && await browse.getAttribute('href') === base+'?view=integrations'
       ? null : 'empty inventory';
  }
  for (const [i, pin] of pins.entries()) {
    const row = rows.nth(i);
    const platform = w.apps.find(a => a.id === pin.platformId && a.teamId === teamId);
    if (pin.platformId && !platform) return 'unknown platform';
    const inherited = pin.scope === 'workspace' && !!pin.platformId;
    const scope = platform?.displayName ?? (pin.scope === 'workspace' ? 'Entire workspace' : 'Team');
    const line = pin.version + ' · ' + scope + (inherited ? ' · Workspace default' : '') +
      (pin.candidate ? ' · Staging candidate' : '');
    if (!(await row.getByText(pin.package,{exact:true}).isVisible()) ||
        !(await row.getByText(line,{exact:true}).isVisible()) ||
        !(await row.getByText(pin.state[0]!.toUpperCase()+pin.state.slice(1),{exact:true}).isVisible()) ||
        !(await row.locator('summary').and(page.getByText('Manage',{exact:true})).isVisible()))
      return 'package, version, scope or status';
    if (pin.blocker && !(await row.getByText(pin.blocker,{exact:true}).isVisible())) return 'blocker';
    const forms = row.locator('details form[method=post]');
    const actions = [pin.state==='disabled'?'enable':'disable'];
    if (pin.rollbackReleaseId && !inherited) actions.push('rollback');
    if (await forms.count() !== actions.length) return 'management action count';
    for (const [n,action] of actions.entries()) {
      const form = forms.nth(n);
      if (await form.locator('[name=package]').inputValue() !== pin.package ||
          await form.locator('[name=platformId]').inputValue() !== (pin.platformId ?? '') ||
          await form.locator('[name=revision]').inputValue() !== String(inherited ? 0 : pin.revision) ||
          await form.locator('button[name=action]').getAttribute('value') !== action)
        return 'management target';
      if (action !== 'disable' && await form.locator('[name=releaseId]').inputValue() !==
          (action==='rollback' ? pin.rollbackReleaseId : pin.releaseId)) return 'release target';
    }
  }
  return null;
}

// Both historical spoke catalog bookmarks share a page. Verify the complete
// owner storefront and its destinations, not just the common Marketplace title.
export async function storefront(page: Page, world: World, path: string) {
  const team = world.teams.find(t => t.id === world.store.teamId);
  if (!team || team.role !== 'owner' || world.installation.role !== 'spoke') return 'spoke owner';
  const base = '/dashboard/teams/'+team.slug+'/marketplace';
  if (path !== base+'?view=integrations') return 'catalog path';
  const main = page.locator('main');
  const tabs = main.getByRole('navigation',{name:'Marketplace sections',exact:true});
  const selected = tabs.locator('a[aria-current=page]');
  const add = main.getByRole('link',{name:'Add from npm',exact:true});
  const search = main.getByRole('searchbox',{name:'Search integrations',exact:true});
  if (await selected.count()!==1 || await selected.innerText()!=='Integrations' ||
      await selected.getAttribute('href')!==path || !(await add.isVisible()) ||
      await add.getAttribute('href')!==path+'&add=1' ||
      await tabs.getByRole('link',{name:'Installed',exact:true}).getAttribute('href')!==base+'?view=installed' ||
      !(await search.isVisible()) || await search.inputValue()!=='' ||
      !(await main.getByRole('button',{name:'Search',exact:true}).isEnabled()) ||
      await main.getByRole('alert').count() || await main.locator('form[method=post]').count())
    return 'catalog navigation';
  const rows = main.locator('.integration-row');
  if (!world.integrations.length || await rows.count()!==world.integrations.length) return 'catalog count';
  for (const [i,item] of world.integrations.entries()) {
    const row = rows.nth(i);
    const link = row.getByRole('link',{name:item.name,exact:true});
    if (!(await link.isVisible()) || await link.getAttribute('href')!==path+'&integration='+encodeURIComponent(item.id) ||
        !(await row.getByText(item.capabilities[0]!,{exact:true}).isVisible())) return 'entry '+item.id;
  }
  return null;
}
