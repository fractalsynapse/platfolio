import type { Page } from '@playwright/test';
import type { World } from '../../../fixtures/entities/world.ts';

// These three queues have the same heading, address and report subjects.
// The visible priority reason distinguishes a funded report from fallback
// ordering by age, including the case where the credit service is down.
export async function supportQueue(page: Page, world: World, path: string) {
  const base = '/dashboard/teams/fractalsynapse/support/platfolio';
  const records = world.triage.queue;
  if (path !== base || world.installation.role !== 'spoke' ||
      !world.teams.some(t => t.slug === 'fractalsynapse' && t.role === 'owner') ||
      records.length !== 2 || records[0]?.priority?.reason !== 'team_boost' ||
      records[0]?.priority?.severity !== 'normal' || records[1]?.priority) return false;
  const main = page.locator('main');
  const tab = main.getByRole('navigation', {name:'Project support', exact:true})
    .getByRole('link', {name:'Feedback', exact:true});
  const section = main.locator('section').filter({has: page.getByRole('heading', {name:'Feedback', level:2, exact:true})});
  const rows = section.locator(':scope > ul > li');
  if (!(await tab.isVisible()) || await tab.getAttribute('aria-current') !== 'page' ||
      await tab.getAttribute('href') !== base || await rows.count() !== records.length ||
      await main.getByRole('alert').count()) return false;
  for (const [i,{report}] of records.entries()) {
    const row = rows.nth(i);
    const link = row.getByRole('link', {name:report.message, exact:true});
    const status = report.status.replaceAll('_',' ') + (i === 0 ? ' · normal · Team credit boost' : '');
    if (!(await link.isVisible()) || await link.getAttribute('href') !== base + '/feedback/' + report.id ||
        !(await row.getByText(status,{exact:true}).isVisible())) return false;
  }
  return true;
}
