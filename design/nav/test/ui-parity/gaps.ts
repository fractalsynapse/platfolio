// Diagnose where an in-workflow path must enter a disconnected group. A cycle
// can have an incoming link on every screen and still have no way in.
export function gaps(entry: string, members: string[], edges: (key: string) => string[]) {
  const allowed = new Set(members);
  const next = new Map(members.map(id => [id, edges(id).filter(to => allowed.has(to))]));
  const paths = (root: string) => {
    const found = new Set([root]);
    for (const key of found) for (const dest of next.get(key)!) found.add(dest);
    return found;
  };
  const reached = paths(entry);
  const missing = members.filter(id => !reached.has(id));
  const closure = new Map(missing.map(id => [id, paths(id)]));
  const roots: string[][] = [];
  const grouped = new Set<string>();
  for (const id of missing) {
    if (grouped.has(id)) continue;
    const incoming = missing.filter(from => closure.get(from)!.has(id));
    const peers = incoming.filter(from => closure.get(id)!.has(from));
    for (const peer of peers) grouped.add(peer);
    // Count source components only. Downstream groups already have a path
    // from one of these sources, even if that path needs separate repairs.
    if (incoming.length === peers.length) roots.push(peers);
  }
  return { missing, roots };
}

// Suggest intermediate screens for review. These paths can cross workflow
// boundaries and never count towards the in-workflow reachability check.
export function bridges(entry:string, members:string[], edges:(id:string)=>string[]) {
  const {missing, roots}=gaps(entry,members,edges);
  const outside=new Set(missing);
  const paths=new Map<string,string[]>(members.filter(id=>!outside.has(id)).map(id=>[id,[id]]));
  const suggestions:string[][]=[];
  for (const [id,path] of paths) {
    for (const next of edges(id)) {
      if (paths.has(next)) continue;
      const route=[...path,next];
      paths.set(next,route);
      if (roots.some(group=>group.includes(next) && !group.some(key=>key!==next && paths.has(key))))
        suggestions.push(route);
    }
  }
  return suggestions;
}

// A shared address is a lead for a fixture event, never proof of the state.
// Discard ambiguous controls even when one of the two links has the right URL.
type Control=import('./inventory.ts').Inventory['controls'][number];
export function pairedLinks(web:Control[],design:Control[],target:string) {
  return web.filter(c=>{
    if (c.role!=='link'||c.disabled||!c.targets.includes(target)) return false;
    return [web,design].every(side=>{
      const matches=side.filter(x=>x.role==='link' && x.region===c.region && x.menu===c.menu && x.name===c.name);
      return matches.length===1 && !matches[0]!.disabled &&
        JSON.stringify(matches[0]!.targets)===JSON.stringify(c.targets);
    });
  });
}
