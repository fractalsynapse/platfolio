import type { Page } from '@playwright/test';
import type { World } from '../../../fixtures/entities/world.ts';

// A return from a provider must retain the current evidence, including an
// expired grant or a disconnected marketplace. Never substitute a fresh team.
export async function connections(page: Page, world: World, path: string, role: 'hub' | 'spoke') {
  const team = world.teams.find(t => path === '/dashboard/teams/' + t.slug + '/connections');
  if (!team || team.role !== 'owner' || world.installation.role !== role) return 'team or installation';
  const records = world.access.byTeam.get(team.id);
  if (!records?.length || records.some(record => record.teamId !== team.id)) return 'provider scope';
  const providers = records.filter(record => record.integrationId !== 'marketplace');
  const main = page.locator('main');
  const lists = main.locator('.connection-rows');
  const rows = lists.first().locator(':scope > li');
  const spoke = role === 'spoke';
  if (await lists.count() !== (spoke ? 2 : 1) || await rows.count() !== providers.length + 1 ||
      !(await main.getByRole('heading',{name:'Providers',exact:true}).isVisible()) ||
      await main.getByRole('heading',{name:'Included services',exact:true}).count() !== Number(spoke) ||
      await main.getByRole('link',{name:'Browse integrations',exact:true}).getAttribute('href') !== '/integrations')
    return 'service groups';
  const labels = { pending:'Pending', verified:'Verified', failed:'Unavailable', expired:'Expired', revoked:'Revoked' };
  for (const [i, provider] of providers.entries()) {
    const row = rows.nth(i);
    const name = provider.label ?? provider.integrationId;
    const link = row.getByRole('link',{name:'Review '+name+' access',exact:true});
    const time = provider.evidence?.observedAt;
    if (!time || !(await link.isVisible()) || await link.getAttribute('href') !== path+'/'+encodeURIComponent(provider.id) ||
        await link.innerText() !== (provider.status==='verified'?'View connection':'Review access') ||
        await row.locator('strong').innerText() !== name ||
        !(await row.getByText(labels[provider.status],{exact:true}).isVisible()) ||
        await row.locator('time').getAttribute('datetime') !== time ||
        await row.locator('time').innerText() !== 'Checked '+time.slice(0,16).replace('T',' ')+' UTC')
      return 'provider '+provider.id;
  }
  const runners = rows.last();
  if (!(await runners.getByText('Available',{exact:true}).isVisible()) ||
      await runners.getByRole('link',{name:'Manage server runners'}).getAttribute('href') !== path+'/server-runners')
    return 'runner access';
  if (spoke) {
    const services = lists.last().locator(':scope > li');
    const marketplace = records.find(r => r.integrationId==='marketplace');
    if (await services.count() !== 2 || !world.access.registries.get(team.id)?.evidence?.some(
      e => e.reference==='Registry storage endpoint' && e.result==='verified') ||
      !(await services.first().getByText('Ready',{exact:true}).isVisible()) ||
      await services.first().getByRole('link',{name:'Open registry'}).getAttribute('href') !== path+'/registry')
      return 'registry';
    if (!marketplace || !(await services.last().getByText(marketplace.status==='verified'
        ? 'Connected' : labels[marketplace.status],{exact:true}).isVisible()) ||
        await services.last().getByRole('link',{name:'Open marketplace connection'}).getAttribute('href') !== path+'/'+marketplace.id)
      return 'marketplace';
  }
  return null;
}
