import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';
import {applyStagingRedeploy} from '../../../fixtures/operations/mcp.ts';
import {isDeepStrictEqual} from 'node:util';

const plan='mcp-redeploy-studio-web-staging';
const assistant='Deployment assistant · GR-061';
export async function agentHandoff(page:Page,prefix:string,world:World,start:URL) {
  const operation='/dashboard/operations/'+plan;
  const view=page.getByRole('link',{name:'View operation',exact:true});
  const main=page.locator('main');
  if (start.hostname!=='127.0.0.1' || start.protocol!=='http:' ||
      start.pathname!==prefix+'/dashboard/changes/'+plan || start.search || start.hash || page.url()!==start.href ||
      !await main.getByText('Approval recorded for this change.',{exact:true}).isVisible() ||
      !await main.getByText(assistant+' requested this change.',{exact:false}).isVisible() ||
      await view.count() || await main.getByRole('button',{name:'Approve redeploy'}).count())
    throw Error('Missing human approval or premature apply');
  const digest=await main.locator('details dd code').textContent();
  if (!digest || digest!==world.change?.plan.digest || !/^sha256:[0-9a-f]{64}$/.test(digest))
    throw Error('Approved plan digest changed');
  const response=prefix ? await fetch(start.origin+prefix+'/events/agent',{method:'POST',headers:{origin:start.origin},redirect:'error'})
    : await applyStagingRedeploy(world);
  if (response.status!==202) throw Error('Agent apply failed '+response.status);
  const body=await response.json();
  const job=body.result;
  const traces=prefix?(await (await fetch(start.origin+prefix+'/trace',{redirect:'error'})).json()).mcp:world.toolTraces;
  const trace=traces[0];
  if (!body.ok || job?.id!==plan || job.planId!==plan || job.state!=='queued' || job.action!=='redeploy' ||
      !isDeepStrictEqual(job.scope,world.change.plan.scope) || traces.length!==1 ||
      trace.tool!=='platfolio_apply_approved_change' || trace.operation!=='applyPlan' || trace.status!==202 ||
      trace.scope!=='resolved_record' || trace.actor!==world.session.subjectId ||
      trace.installation!==world.installation.id || trace.handoff!=='approval-'+plan ||
      !isDeepStrictEqual(trace.input,{planId:plan,requestKey:'staging-grant-GR-061-'+trace.handoff,
        input:{approvalId:trace.handoff,digest}})) throw Error('Unexpected delegated operation');
  const read=await page.reload({waitUntil:'load',timeout:5000});
  if (read?.status()!==200 || page.url()!==start.href ||
      await view.getAttribute('href')!==operation || await main.locator('details dd code').textContent()!==digest)
    throw Error('The linked operation did not appear on the approved plan');
  await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),view.click({timeout:3000})]);
  if (page.url()!==start.origin+prefix+operation || !await main.getByText(assistant,{exact:true}).isVisible())
    throw Error('Wrong requesting grant on operation');
  return prefix+operation;
}
