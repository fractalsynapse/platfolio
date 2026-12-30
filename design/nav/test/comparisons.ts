import {expect, type FrameLocator} from '@playwright/test';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {catalog} from '../../viewer/catalog/index.ts';

const compared=new Set(catalog.comparisons.flatMap(group=>group.states.flat()));

// Compare what a reviewer can read and change. Hidden request keys, session
// prefixes and unrelated shell controls must never count as a distinction.
async function fingerprint(frame:FrameLocator) {
  return frame.locator('main, body.platfolio-auth:not(:has(main))').evaluate(main=>{
    const fields=Array.from(main.querySelectorAll<HTMLInputElement>('input,select,textarea,details,button[aria-pressed]'))
      .filter(el=>el.getClientRects().length && el.type!=='password')
      .map(el=>[el.name,el.files?.[0]?.name ?? el.value,el.checked,el.hasAttribute('open'),el.getAttribute('aria-pressed')]);
    return [(main as HTMLElement).innerText.replace(/\s+/g,' '),fields];
  });
}

export function comparisons() {
  const observed=new Map<string,string>();
  async function inspect(product:FrameLocator,id:string) {
    if (!compared.has(id)) return;
    const scenario=catalog.screens[id]!.scenario!;
    const visible=[await fingerprint(product)];
    if (['priorities-edit','priorities-vote','priorities-converted'].includes(scenario)) {
      const link=product.getByRole('link',{name:'Team priorities',exact:true});
      await expect(link).toHaveAttribute('href','/dashboard/teams/harbor-studio/projects/platfolio/priorities');
      await expect(product.locator('main form[method=post]')).toHaveCount(0);
      if(scenario==='priorities-edit') {
        await expect(link).toBeFocused();
        await expect(link).toBeInViewport();
      } else await expect(link).not.toBeFocused();
      visible.push([await link.evaluate(el=>el===document.activeElement?'focused team editor link':'unfocused team editor link')]);
    }
    if (scenario==='priorities-redistribute'||scenario==='priorities-compare') {
      const panel=product.locator('[data-priority-workspace] details');
      const draft=scenario==='priorities-redistribute';
      await expect(panel.locator('[data-credits=guided-custom-domains]')).toHaveValue(draft?'7':'5');
      await expect(panel.locator('[data-credits=dns-alert]')).toHaveValue(draft?'2':'4');
      await expect(panel.getByRole('button',{name:'Save team ballot',exact:true})).toBeEnabled({enabled:draft});
      visible[0]=await fingerprint(product);
    }
    if (scenario.startsWith('report-')) {
      const widget=product.frameLocator('[data-dock-app=feedback]');
      await expect(widget.locator('main')).toBeVisible();
      if (['report-allocate','report-choose'].includes(scenario)) {
        await expect(widget.locator('input[type=number]')).toHaveValue(scenario==='report-choose'?'2':'3');
      }
      if (['report-preview','report-expand','report-dock-preview'].includes(scenario)) {
        await expect(product.locator('[data-capture-preview]')).toBeVisible();
        await expect(product.locator('[data-zoom-capture]')).toHaveAttribute('aria-pressed',String(scenario==='report-expand'));
      }
      if (['report-unavailable','report-unsupported'].includes(scenario))
        await expect(product.locator('[data-capture-host]')).toBeDisabled();
      visible.push(await fingerprint(widget));
      visible.push([await product.locator('[data-feedback-dock]').innerText()]);
    }
    observed.set(id,createHash('sha256').update(JSON.stringify(visible)).digest('hex'));
  }
  async function verify(file:string,errors:Set<string>) {
    const rows=catalog.comparisons.map(({reason,states})=>{
      const seen=new Set<string>();
      for (const ids of states) {
        for (const id of ids) {
          const digest=observed.get(id);
          if (!digest || seen.has(digest)) errors.add('Missing or indistinguishable state '+id+' · '+reason);
        }
        for (const id of ids) seen.add(observed.get(id)!);
      }
      return {reason,states,fingerprints:Object.fromEntries(states.flat().map(id=>[id,observed.get(id)]))};
    });
    await writeFile(file,JSON.stringify(rows,null,2));
  }
  return {inspect,verify};
}
