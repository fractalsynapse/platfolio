import type { Model } from '../../nav/src/server/contracts.ts';

const teams = [
  ['northstar', 'Northstar Studio', 'Builds collaboration tools for distributed product teams.', 1],
  ['harbor', 'Harbor Labs', 'Makes tools for small teams to organize and share knowledge.', 1],
  ['meridian', 'Meridian Works', 'Develops open tools for technical operations.', 2],
  ['daybreak', 'Daybreak Systems', 'Builds lightweight tools for independent studios.', 2],
  ['signalgrove', 'Signal Grove', 'Maintains community publishing tools.', 2],
  ['openfield', 'Openfield Studio', 'Builds small-business workflow apps.', 3],
  ['paperline', 'Paperline', 'Makes research and note-taking tools.', 3],
  ['fern', 'Fern Workshop', 'Develops planning tools for teams.', 4],
  ['blueoak', 'Blue Oak Tools', 'Builds tools for data handoffs.', 4],
  ['copperline', 'Copperline', 'Makes tools for independent publishers.', 4],
] as const;
const credits = { northstar:1, harbor:2, meridian:3, fern:4 };

export function contributors(draft:boolean): Model['Contributor'][] {
  return teams.flatMap(([handle,displayName,bio,level])=>{
    const tier=draft ? credits[handle as keyof typeof credits] : level;
    if (!tier) return [];
    return [{team:handle,tier,profile:{public:true,displayName,handle,bio,website:'https://'+handle+'.example'}}];
  });
}
