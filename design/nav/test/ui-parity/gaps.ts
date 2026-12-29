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
