// Exact pre-migration actions at 6d81987e8. Public journeys stay on the hub,
// while the catalog and setup journeys stay in the original private team.
import type { Screen } from './index.ts';
type Action=NonNullable<Screen['actions']>[number];
export const newMarketScreens=new Set(['managed-app-hub-marketplace']);
export const marketMoves=new Map<string,{previous:Action;destination:string}>();
function add(source:string,label:string,old:string,next:string,link?:string) {
  const previous:Action={label,kind:'open',destination:'managed-app-'+old};
  if(link)previous.control={role:'link',name:link};
  marketMoves.set('managed-app-'+source+'/'+label,{previous,destination:'managed-app-'+next});
}
for(const [slug,title,version,steps] of [
  ['treeseed','TreeSeed','0.1.0',['install','configure-services','storage-choice','storage-missing','hosting-blocked','identity-blocked']],
  ['treedx','TreeDX','0.3.0',['provider-configure']],
] as const) {
  for(const page of ['listing','release'])newMarketScreens.add('managed-app-team-'+slug+'-'+page);
  for(const page of ['listing','releases','release','previous-release','release-verification'])
    add(slug+'-'+page,'Marketplace','catalog','hub-marketplace');
  const review=slug==='treeseed'?'review':'provider-review';
  for(const step of ['catalog',review,...steps])add(step,title,slug+'-listing','team-'+slug+'-listing');
  add(review,version,slug+'-release','team-'+slug+'-release');
  for(const step of steps)for(const label of [version,'Release notes'])
    add(step,label,slug+'-release','team-'+slug+'-release',slug+'-'+version+' release notes');
}
add('storage-missing','View TreeDX release','treedx-release','team-treedx-release');
