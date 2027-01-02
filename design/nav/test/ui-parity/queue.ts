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

// Returning to the ranked queue must preserve the decision and evidence of
// the selected proposal. Replacing the queue with its initial seed loses both.
export async function technicalQueue(page: Page, world: World, path: string) {
  const states: Record<string,string> = {
    accepted:'accepted', risks:'under_review', released:'delivered', implementing:'implementing',
    overlap:'under_review', revised:'staging', returned:'implementing', first:'staging',
    ...(world.triage.queueVisit==='technical'?{age:'ready'}:{}),
    ...(world.triage.queueVisit==='priority'?{queue:'ready'}:{}),
    ranked:'ready', delivery:'delivered',
  };
  const records=world.triage.reviews;
  if (path!=='/dashboard/teams/fractalsynapse/support/platfolio/reviews' ||
      world.installation.role!=='spoke' ||
      !world.teams.some(t=>t.slug==='fractalsynapse' && t.role==='owner') ||
      records.length!==2 || records[0]?.id!=='review-dns' ||
      records[0].publicProposalId!=='guided-custom-domains' ||
      records[0].state!==states[world.triage.mode] ||
      records[1]?.id!=='review-alerts' || records[1].state!=='ready') return false;
  const main=page.locator('main');
  const tab=main.getByRole('navigation',{name:'Project support',exact:true})
    .getByRole('link',{name:'Technical review',exact:true});
  const rows=main.locator('ul.workspace-list > li');
  if (!(await tab.isVisible()) || await tab.getAttribute('aria-current')!=='page' ||
      await tab.getAttribute('href')!==path || await rows.count()!==records.length ||
      await main.locator('[role=alert], [role=status]').count()) return false;
  for (const [i,item] of records.entries()) {
    const name=item.evidence?.[0]?.reference;
    if (!name || item.rank!==i+1 || item.projectId!=='platfolio') return false;
    const row=rows.nth(i);
    const link=row.getByRole('link',{name,exact:true});
    const rank='Rank '+item.rank+' · '+item.state.replaceAll('_',' ');
    if (!(await link.isVisible()) || await link.getAttribute('href')!==path+'/'+item.id ||
        !(await row.getByText(rank,{exact:true}).isVisible())) return false;
  }
  return true;
}
