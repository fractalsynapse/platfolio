import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';

const project='remove-studio-sandbox', environment='remove-workbench-staging';

export async function confirmRemoval(page:Page,prefix:string,state:World|undefined,scope:'workspace'|'staging',step?:'acknowledge'|'name') {
  const workspace=scope==='workspace';
  const id=workspace?project:environment;
  const change=state?.change;
  const plan=change?.plan;
  const url=new URL(page.url());
  if (!state || url.hostname!=='127.0.0.1' || url.protocol!=='http:' ||
      url.pathname!==prefix+'/dashboard/changes/'+id || url.search || !plan ||
      plan.id!==id || plan.blockers.length || plan.approval!=='human' ||
      (!prefix && (change?.approval || change?.operation)) ||
      (workspace ? state.installation.role!=='hub' || plan.action!=='remove_private_workspace' ||
        plan.scope.teamId!=='fractalsynapse' || plan.scope.spokeId!=='studio-sandbox' ||
        plan.targetConnection!=='railway' || plan.scope.appId || plan.scope.environment :
        state.installation.role!=='spoke' || plan.action!=='remove' || plan.scope.teamId!=='product-engineering' ||
        plan.scope.appId!=='product-engineering-workbench' || plan.scope.environment!=='staging' || plan.scope.spokeId))
    throw Error('Incorrect simulated removal scope');
  const form=page.locator('form.remove-confirmation[method=post]');
  const target=workspace?'Studio Sandbox':'workbench/staging';
  const field=form.locator('input[name=removeTarget][required]');
  const checked=state.scenario==='review-remove-studio-sandbox-confirm';
  const entered=state.scenario==='review-remove-studio-sandbox-project-name-entered';
  if ((!checked && !entered && state.scenario!=='review-'+id) ||
      await form.locator('label[for=remove-target] code').innerText()!==target ||
      await field.inputValue()!==(entered?target:'') ||
      await form.locator('input[type=checkbox]').count()!==(workspace?2:0))
    throw Error('Incorrect initial confirmation');
  if (workspace) for(const name of ['outsideApps','outsideBackups']) {
    const input=form.locator('input[name='+name+'][required]');
    if (await input.isChecked()!==(checked||entered)) throw Error('Unexpected prefilled acknowledgment');
    if (!checked && !entered) await input.check({timeout:3000});
  }
  if (step) {
    if (!workspace || entered || checked!==(step==='name')) throw Error('Invalid removal step');
    if (checked) await field.fill(target);
    await form.locator(':focus').blur();
    if (await form.locator('input:checked').count()!==2 || await field.inputValue()!==(checked?target:'') ||
        await form.evaluate((el:HTMLFormElement)=>el.matches(':valid'))!==checked)
      throw Error('Invalid partial confirmation');
    return;
  }
  if (!entered) await field.fill(target);
  if (!await form.evaluate((el:HTMLFormElement)=>el.checkValidity())) throw Error('Invalid scope confirmation');
}

export function removalResult(state:World|undefined,scope:'workspace'|'staging') {
  const change=state?.change;
  const workspace=scope==='workspace';
  const op=change?.operation;
  if (!change || !op || op.id!==(workspace?project:environment) || op.action!==change.plan.action ||
      change.approval?.digest!==change.plan.digest || change.approval.planId!==op.id || op.planId!==op.id ||
      op.state!==(workspace?'applying':'succeeded') ||
      !op.evidence.some(e=>e.source==='provider' && e.result===(workspace?'pending':'verified')) ||
      !op.evidence.some(e=>e.source==='application' && e.result===(workspace?'pending':'verified')))
    throw Error('Unproven removal operation');
}
