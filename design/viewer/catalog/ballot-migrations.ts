// Fixed audit of the seven withdrawn public writes at 7eed5ec39.
// Catalog checks and comparisons must reject substitutions in either direction.
import { isDeepStrictEqual } from 'node:util';
const entries = [
  ['personal-review-a1f1fe8a', 'personal-saved-c6751067', 'save'],
  ['reallocate-eced3036', 'reallocation-review-846ef0b5', 'review'],
  ['reallocation-review-846ef0b5', 'saved-7cffe476', 'save'],
  ['stale-24264035', 'team-credits-draft-ballot-df19d67d', 'refresh'],
  ['team-credits-draft-stale-1f7d0dc5', 'team-credits-draft-ballot-df19d67d', 'refresh'],
  ['vote-review-8bed9457', 'vote-saved-3f846b1e', 'save'],
  ['vote-2994880d', 'vote-review-8bed9457', 'review'],
 ] as const;
const proposal='proposals-guided-custom-domains-';
const team='dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-';
export const ballotMigrations = new Map(entries.map(([from,to,task])=>[proposal+from,{
  label:{save:'Save team ballot',review:'Review team allocation',refresh:'Team priorities'}[task],
  destination:team+{save:'saved-557d50fc',review:'review-4988097f',refresh:'3749e2d8'}[task],
  kind:task==='review'?'open':task==='save'?'submit':'recovery',
  teamBallot:task,
  migratedFrom:{
    label:{save:'Save vote',review:'Review ballot',refresh:'Refresh ballot'}[task],
    destination:proposal+to, kind:task==='refresh'?'recovery':'submit'
  }
}]));
export function approvedMigration(id:string,action:unknown,old:unknown) {
  const entry=ballotMigrations.get(id);
  return !!entry && isDeepStrictEqual(entry,action) && isDeepStrictEqual(entry.migratedFrom,old);
}
