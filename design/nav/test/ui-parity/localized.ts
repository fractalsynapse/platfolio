import type {Locator} from '@playwright/test';

// The replay context is en-US in UTC. Check both the machine instant and
// the entire visible label, independently of the product formatter.
export async function instant(container:Locator, iso:string, prefix='', suffix='') {
  const date=new Date(iso);
  const hour=date.getUTCHours();
  const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[date.getUTCMonth()];
  const label=month+' '+date.getUTCDate()+', '+date.getUTCFullYear()+', '+(hour%12||12)+':'+iso.slice(14,16)+(hour<12?' AM':' PM')+' UTC';
  const time=container.locator('xpath=descendant-or-self::time[@datetime="'+iso+'"]');
  return await time.count()===1 && await time.isVisible() &&
    (await container.innerText()).replaceAll('\u202f',' ')===prefix+label+suffix;
}
