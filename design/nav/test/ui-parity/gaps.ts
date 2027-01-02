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

// Diagnostic routing only. Traverse other workflows, preferring fewer
// untested clicks and then shorter paths. An address can have many states.
export type Lead={target:string; candidate?:Pick<Control,'name'|'region'|'menu'> & {states:number}};
export function leads(starts:string[], neighbors:(id:string)=>Lead[]) {
  const paths=new Map<string,{start:string;pending:number;steps:Lead[]}>();
  const queue=new Set(starts);
  for(const start of starts) paths.set(start,{start,pending:0,steps:[]});
  const better=(a:{pending:number;steps:Lead[]},b:typeof a)=>
    a.pending<b.pending || (a.pending===b.pending && a.steps.length<b.steps.length);
  while(queue.size){
    let key=queue.values().next().value!;
    for(const id of queue) if(better(paths.get(id)!,paths.get(key)!)) key=id;
    queue.delete(key);
    const path=paths.get(key)!;
    for(const step of neighbors(key)){
      const pending=path.pending+Number(!!step.candidate);
      const previous=paths.get(step.target);
      if(previous && (previous.pending<pending ||
          previous.pending===pending && previous.steps.length<=path.steps.length+1)) continue;
      paths.set(step.target,{start:path.start,pending,steps:[...path.steps,step]});
      queue.add(step.target);
    }
  }
  return paths;
}

// Both categories fail the comparison. Distinguish new work from regressions.
export function missingChanges(members:string[],previouslyMissing:string[],missing:string[]) {
  return {
    lost:missing.filter(id=>members.includes(id) && !previouslyMissing.includes(id)),
    addedUnreachable:missing.filter(id=>!members.includes(id)),
  };
}

// A report can predate a new screen, label or interaction contract.
// Consume each observation at most once and never credit stale definitions.
export function matchActions<A,E extends {action:A}>(declared:A[],observed:E[]) {
  const unused=[...observed];
  const rows=declared.map(action=>{
    const key=JSON.stringify(action);
    const index=unused.findIndex(row=>JSON.stringify(row.action)===key);
    return index<0?undefined:unused.splice(index,1)[0];
  });
  return {rows,stale:unused.length};
}

// Only propose a common entry if the same source is already reachable inside
// every workflow in the group. A proposed entry never supplies an edge.
export function entryQueue(rows:{workflow:string;reachable:string[];roots:string[][]}[]) {
  const byGroup=new Map<string,{targets:string[];workflows:string[];sources:string[]}>();
  for (const {workflow,reachable,roots} of rows) for (const group of roots) {
    const targets=[...group].sort();
    const key=JSON.stringify(targets);
    const item=byGroup.get(key)??{targets,workflows:[],sources:[...reachable]};
    item.workflows.push(workflow);
    const available=new Set(reachable);
    item.sources=item.sources.filter(id=>available.has(id));
    byGroup.set(key,item);
  }
  return [...byGroup.values()].sort((a,b)=>b.workflows.length-a.workflows.length ||
    a.targets[0]!.localeCompare(b.targets[0]!));
}

// Match the exact reference lookup used by the action verifier. Grouping a
// shared URL cannot confer reachability or authorize a sibling substitution.
export function referenceSiblings(
  screens:Record<string,{url?:string;scenario?:string}>,
  cells:Record<string,{semantics:string}>,
  targets:string[],
) {
  return [...new Set(targets)].map(target=>{
    const entry=screens[target];
    if (!entry) throw Error('Missing screen '+target);
    const atAddress=entry.url?Object.keys(screens).filter(id=>screens[id]!.url===entry.url):[];
    const signature=(id:string)=>cells[id+'/1440/light']?.semantics;
    const missing=atAddress.filter(id=>!signature(id));
    const matches=atAddress.filter(id=>signature(id) && signature(id)===signature(target));
    const status=!entry.url?'no-address':missing.length?'incomplete':matches.length>1?'ambiguous':'distinct';
    return {target,scenario:entry.scenario,url:entry.url,status,atAddress,matches,missing};
  });
}
