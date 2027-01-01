import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {supportConsent,triageOperation} from '../../fixtures/operations/triage.ts';

const origin='http://127.0.0.1:4328';
test('support consent requires a pending request and current private owner and is consumed once',()=>{
  const w=world('triage-expired',origin);
  const history=structuredClone(w.triage.agent.sources);
  assert.match(history![0]!,/Authorization expired/);
  assert.equal(supportConsent(w,true),false);
  const path={projectId:'platfolio',teamId:'fractalsynapse'};
  const authorize=()=>triageOperation(w,'authorizeSupportAgent',path,{continuation:'support-agent'},new Request(origin));
  assert.equal(authorize()?.status,200);
  assert.ok(supportConsent(w));
  const team=w.teams.find(t=>t.id===path.teamId)!;
  team.role='member';
  assert.equal(supportConsent(w,true),false);
  team.role='owner';
  assert.equal(w.triage.agent.state,'awaiting_auth');
  assert.ok(supportConsent(w,true));
  assert.equal(w.triage.agent.state,'ready');
  assert.deepEqual(w.triage.agent.sources,history);
  assert.equal(supportConsent(w,true),false);
  assert.equal(authorize()?.status,412);
});
