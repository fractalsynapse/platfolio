import test from 'node:test';
import assert from 'node:assert/strict';
import {starterArrival,starterTrace,starterEditors} from './starter-hosting.ts';

test('the shared source editor requires both references and the complete starter history',()=>{
  const [image,hosting]=starterEditors;
  assert.ok(starterArrival(hosting!,starterEditors));
  assert.ok(!starterArrival(image!,starterEditors));
  assert.ok(!starterArrival(hosting!,[hosting!]));
  assert.ok(!starterArrival(hosting!,[...starterEditors,'unexpected']));
  const form=['GET getApp 200  ','GET getAppDeploymentDefinition 200  ','GET getAppComposeSource 200  '];
  const trace=[...form,...form,'POST createEnvironment 201 name ','GET getHostingMappings 200  ',
    'GET getEnvironment 200  ','GET getConfiguration 200  ',...form.slice(1)];
  assert.ok(starterTrace(trace));
  for(const index of trace.keys()) assert.ok(!starterTrace(trace.filter((_,i)=>i!==index)));
  assert.ok(!starterTrace([...trace,'POST createEnvironment 201 name ']));
});
