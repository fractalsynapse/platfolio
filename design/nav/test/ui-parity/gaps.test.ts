import test from 'node:test';
import assert from 'node:assert/strict';
import { gaps } from './gaps.ts';

test('identify required incoming transitions even for cycles with no isolated screens', () => {
  const edges:Record<string,string[]> = {
    entry:['outside','ready'], outside:['a'], ready:['entry'],
    a:['b','done'], b:['a'], blocked:['done'], done:['done','ready'],
  };
  const members = ['entry','ready','done','a','b','blocked'];
  const report = () => gaps('entry',members,id => edges[id]!);
  assert.deepEqual(report(), {missing:['done','a','b','blocked'], roots:[['a','b'],['blocked']]});
  edges.ready!.push('b');
  assert.deepEqual(report(), {missing:['blocked'], roots:[['blocked']]});
  edges.b!.push('blocked');
  assert.deepEqual(report(), {missing:[], roots:[]});
});
