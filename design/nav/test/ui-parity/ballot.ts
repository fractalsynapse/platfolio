import type { Page } from '@playwright/test';
import type { World } from '../../../fixtures/entities/world.ts';

export type BallotStep = 'conflict' | 'collapse' | 'expand' | 'remove' | 'redistribute' | 'discard';

export async function editShortlist(page:Page, world:World, step:BallotStep) {
  const view=page.locator('[data-priority-workspace]');
  const panel=view.locator('details');
  const toggle=panel.locator('summary');
  const save=panel.getByRole('button',{name:'Save team ballot',exact:true});
  const status=view.locator('[data-draft-status]');
  const ids=['guided-custom-domains','dns-alert'];
  const {allocations,shortlist}=world.priorities;
  if (world.installation.role!=='hub' || !world.teams.some(t=>t.id==='harbor-studio'&&t.role==='owner') ||
      shortlist.size!==2 || allocations.size!==2 || allocations.get(ids[0]!)!==5 || allocations.get(ids[1]!)!==4 ||
      !(await toggle.isVisible()) || (await toggle.innerText()).trim()!=='Shortlisted proposals (2)') return 'budget scope';

  async function check(mode:'clean'|'collapsed'|'removed'|'changed'|'stale') {
    const closed=mode==='collapsed';
    const dirty=mode==='changed'||mode==='removed';
    const stale=mode==='stale';
    const values=dirty&&mode==='removed'?[0,4]:dirty||stale?[7,2]:[5,4];
    if ((await panel.evaluate(el=>el.hasAttribute('open')))===closed ||
        (await status.isVisible())!==(dirty||stale) || (await panel.locator('form').isVisible())===closed)
      return 'disclosure';
    if (!closed && (await save.isEnabled())!==dirty) return 'submission guard';
    if (stale && !(await status.innerText()).includes('The team ballot changed.')) return 'stale notice';
    if (dirty && (await status.innerText())!==(world.commerce.budget.usable+(mode==='removed'?5:0))+' credits available after your changes.')
      return 'balance';
    for (const [i,id] of ids.entries()) {
      const selected=mode!=='removed'||i!==0;
      for (const section of [panel,view.getByRole('region',{name:'Find proposals'})]) {
        const credit=section.locator('[data-credits="'+id+'"]');
        const interest=section.locator('[data-interest="'+id+'"]');
        if ((await credit.inputValue())!==String(values[i]) || (await credit.isEnabled())!==selected ||
            (await interest.isChecked())!==selected) return 'selection '+id;
      }
    }
    const persisted=await view.evaluate(node=>{
      const draft=JSON.parse(sessionStorage.getItem('platfolio.priority-draft.'+node.getAttribute('data-scope'))??'null');
      return draft && {current:draft.revision===node.getAttribute('data-revision'),entries:draft.entries};
    });
    if (!persisted || persisted.current===stale || Object.keys(persisted.entries).length!==(mode==='removed'?1:dirty||stale?2:0))
      return 'draft storage';
    if (dirty||stale) for (const [id,row] of Object.entries(persisted.entries)) {
      if ((row as {credits:number}).credits!==values[ids.indexOf(id)]) return 'draft amount';
    }
  }
  const invalid=await check(step==='conflict'?'changed':step==='discard'?'stale':step==='expand'?'collapsed':'clean');
  if (invalid) return 'before '+invalid;
  if (step==='conflict') {
    const start=page.url();
    const revision=await view.getAttribute('data-revision');
    const other=await page.context().newPage();
    try {
      const response=await other.goto(start,{waitUntil:'load'});
      const peer=other.locator('[data-priority-workspace]');
      if (!revision || response?.status()!==200 || other.url()!==start ||
          await peer.getAttribute('data-revision')!==revision) return 'second ballot revision';
      for (const [i,id] of ids.entries()) {
        const field=peer.locator('details [data-credits="'+id+'"]');
        await field.fill(i===0?'6':'3');
        await field.press('Tab');
        await field.fill(i===0?'5':'4');
        await field.press('Tab');
      }
      const [saved]=await Promise.all([other.waitForNavigation({waitUntil:'load',timeout:5000}),
        peer.getByRole('button',{name:'Save team ballot',exact:true}).click()]);
      const post=saved?.request().redirectedFrom();
      if (saved?.status()!==200 || other.url()!==start+'?saved=1' || post?.url()!==start ||
          post.method()!=='POST' || (await post.response())?.status()!==303 ||
          await peer.getAttribute('data-revision')===revision) return 'concurrent save';
      for (const [i,id] of ids.entries())
        if (await peer.locator('details [data-credits="'+id+'"]').inputValue()!==(i===0?'5':'4')) return 'changed split';
      if (await check('changed')) return 'lost first draft';
      const refreshed=await page.reload({waitUntil:'load'});
      if (refreshed?.status()!==200 || refreshed.request().method()!=='GET' || page.url()!==start ||
          await view.getAttribute('data-revision')!==await peer.getAttribute('data-revision')) return 'revision mismatch';
      return check('stale');
    } finally { await other.close(); }
  }
  if (step==='discard') await panel.getByRole('button',{name:'Discard draft',exact:true}).click();
  else if (step==='expand'||step==='collapse') await toggle.click();
  else if (step==='remove') await panel.locator('[data-interest=guided-custom-domains]').uncheck();
  else {
    for (const [i,id] of ids.entries()) {
      const credit=panel.locator('[data-credits="'+id+'"]');
      await credit.fill(i===0?'7':'2');
      await credit.press('Tab');
    }
    if (!(await save.evaluate(el=>el.matches(':focus-visible')))) return 'missing keyboard focus on Save';
    await view.getByRole('heading',{name:'Team budget',exact:true}).click();
    if (await save.evaluate(el=>el.matches(':focus'))) return 'save retained focus';
  }
  return check(step==='collapse'?'collapsed':step==='remove'?'removed':step==='redistribute'?'changed':'clean');
}

const editor='/dashboard/teams/harbor-studio/projects/platfolio/priorities';
export async function readOnlyBallot(page:Page,task:'save'|'review'|'refresh'|'inspect') {
  const link=page.getByRole('link',{name:'Team priorities',exact:true});
  const panel=page.locator('main section.panel.panel-body').filter({has:link});
  if (await panel.count()!==1 || await panel.locator('input,button,form,select,textarea').count() ||
      await link.getAttribute('href')!==editor || !await link.isVisible() ||
      (task==='refresh' && !await panel.getByRole('alert').isVisible()))
    throw Error('Expected a read-only ballot and team handoff');
  return link;
}

export async function teamHandoff(page:Page,prefix:string,world:World,task:'save'|'review'|'refresh') {
  const origin=new URL(page.url()).origin;
  const link=await readOnlyBallot(page,task);
  const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click()]);
  if (response?.status()!==200 || response.request().method()!=='GET' || page.url()!==origin+prefix+editor ||
      await page.locator('[data-preview-error]').count()) throw Error('Wrong team editor');
  await page.evaluate(async()=>{await document.fonts.ready});
  await page.mouse.move(0,0);
  if (task!=='refresh') {
    const invalid=await editShortlist(page,world,'redistribute');
    if (invalid) throw Error('Team allocation review: '+invalid);
  }
}

export async function readSavedTeam(page:Page,prefix:string) {
  const address=new URL(page.url());
  if (address.pathname+address.search!==prefix+editor+'?saved=1') throw Error('Wrong team ballot redirect');
  for (const reload of [false,true]) {
    if (reload) {
      const response=await page.reload({waitUntil:'load'});
      if(response?.status()!==200 || response.request().method()!=='GET' || page.url()!==address.href)
        throw Error('Wrong team ballot reload');
    }
    const view=page.locator('[data-priority-workspace]');
    const budget=await view.getByRole('region',{name:'Team budget'}).innerText();
    if (!budget.includes('Team ballot saved') || !budget.includes('141 credits available') ||
        await view.getByRole('button',{name:'Save team ballot',exact:true}).isEnabled())
      throw Error('Wrong ballot receipt or balance');
    for (const [id,value] of [['guided-custom-domains','7'],['dns-alert','2']]) {
      const fields=view.locator('[data-credits="'+id+'"]');
      if(await fields.count()!==2 || (await fields.evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value))).some(v=>v!==value))
        throw Error('Saved allocation mismatch '+id);
    }
  }
}
