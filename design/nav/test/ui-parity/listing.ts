import {isDeepStrictEqual} from 'node:util';
import type {Page} from '@playwright/test';
import {catalog} from '../../../viewer/catalog/index.ts';
import type {World} from '../../../fixtures/entities/world.ts';

const listing='dashboard-teams-product-engineering-publishing-field-notes-';
const states=['04e05502','manage-listing-c842a379','published-a2774fb0','releases-and-delivery-fab3b3bc'].map(id=>listing+id);
export function publicationMatches(id:string,matches:string[]) {
  return id===states[0] && isDeepStrictEqual(matches,states) &&
    catalog.comparisons.some(c=>c.states.some(group=>isDeepStrictEqual(group,states)));
}
export async function publication(page:Page,world:World) {
  const {teamId,listings,releases}=world.editions;
  const field=listings.find(l=>l.id==='field-notes');
  const path='/dashboard/teams/product-engineering/publishing/field-notes';
  const tabs=page.getByRole('navigation',{name:'Publishing sections',exact:true});
  const rows=page.locator('main ul.workspace-list > li').filter({has:page.getByRole('link',{name:'View delivery record',exact:true})});
  const versions=releases.filter(r=>r.listingId==='field-notes' && r.status==='published');
  if (teamId!=='product-engineering' || field?.status!=='published' || field.title!=='Field Notes' ||
      !world.teams.some(t=>t.id===teamId && t.role==='owner') ||
      !await tabs.isVisible() || await tabs.locator('[aria-current]').count() ||
      await tabs.getByRole('link',{name:'Listing',exact:true}).getAttribute('href')!==path ||
      await tabs.getByRole('link',{name:'Listing visibility',exact:true}).getAttribute('href')!==path+'?view=visibility' ||
      await tabs.getByRole('link',{name:'Buyer coverage',exact:true}).getAttribute('href')!==path+'?view=coverage' ||
      versions.length!==3 || await rows.count()!==versions.length) throw Error('Incorrect Field Notes listing or controls');
  for(const version of versions) {
    const row=rows.filter({has:page.getByText(version.version,{exact:true})});
    if (await row.count()!==1 || await row.getByRole('link',{name:'View delivery record',exact:true}).getAttribute('href')!==
        path+'?release='+encodeURIComponent(version.id)) throw Error('Wrong Field Notes delivery '+version.id);
  }
}
