import assert from 'node:assert/strict';
import {entries,probes} from '../nav/test/ui-parity/probes.ts';

// Keep route-only probes separate, but make losing or duplicating any
// of their display combinations just as fatal as losing a catalog cell.
export function matrix(ids,candidate){
  assert.deepEqual([...ids].sort(),Object.keys(entries).sort(),'All routes including supplemental probes');
  const seen=new Set(),supplemental=new Set();
  return {
    visit(id,width,theme){
      const k=id+'/'+width+'/'+theme;
      assert(Object.hasOwn(entries,id)&&[1440,768,360].includes(width)&&['light','dark'].includes(theme),k);
      const probe=Object.hasOwn(probes,id);
      assert.equal(Object.hasOwn(candidate,k),!probe,k);
      const store=probe?supplemental:seen;
      assert(!store.has(k),'Duplicate '+k);
      store.add(k);
      return probe;
    },
    complete(){
      assert.equal(seen.size,Object.keys(candidate).length);
      assert.equal(seen.size,6*(ids.length-Object.keys(probes).length));
      assert.equal(supplemental.size,6*Object.keys(probes).length);
      return {protected:seen.size,probes:supplemental.size};
    }
  };
}
