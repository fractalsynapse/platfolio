import type {Page} from '@playwright/test';

export const agentPath='/dashboard/teams/fractalsynapse/support/platfolio/agent';
export const consentPath='/support-authorization';
const expired='Authorization expired · Reconnect the worker account to resume triage.';

export async function consentJourney(page:Page,prefix:string,task:'first'|'reconnect') {
  const root=new URL(page.url()).origin+prefix;
  const at=root+agentPath;
  const reconnect=task==='reconnect';
  const history=page.getByText(expired,{exact:true});
  if (page.url()!==at || await history.count()!==Number(reconnect)) throw Error('Wrong support authorization history');
  if (reconnect) {
    if (!await history.isVisible()) throw Error('Missing expired worker observation');
    const [login]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      page.getByRole('button',{name:'Connect support account',exact:true}).click({timeout:3000})]);
    if (login?.status()!==200 || login.request().method()!=='POST') throw Error('Missing worker login');
  }
  const link=page.getByRole('link',{name:'Codex sign-in',exact:true});
  if (page.url()!==at || !await page.getByText('EXAMPLE-ONLY',{exact:true}).isVisible() ||
      await link.getAttribute('target')!=='_blank' ||
      ![consentPath,new URL(page.url()).origin+consentPath].includes(await link.getAttribute('href')??''))
    throw Error('Invalid local support handoff');
  const [popup]=await Promise.all([page.context().waitForEvent('page',{timeout:5000}),link.click({timeout:3000})]);
  try {
    await popup.waitForLoadState('load');
    if (popup.url()!==root+consentPath || !await popup.getByRole('heading',{name:'Authorize support worker',exact:true}).isVisible() ||
        !await popup.getByText('This local handoff only permits reading reports and writing drafts.',{exact:true}).isVisible())
      throw Error('Unexpected support consent '+popup.url());
    const [response]=await Promise.all([popup.waitForNavigation({waitUntil:'load',timeout:5000}),
      popup.getByRole('button',{name:'Authorize',exact:true}).click({timeout:3000})]);
    const post=response?.request().redirectedFrom();
    if (post?.url()!==root+consentPath || post.method()!=='POST' || post.postData()!=='next=authorize' ||
        (await post.response())?.status()!==303 || response?.status()!==200 || popup.url()!==at ||
        !await popup.getByRole('button',{name:'Disconnect support account',exact:true}).isVisible())
      throw Error('Missing worker authorization return '+JSON.stringify([popup.url(),response?.status(),post?.url()]));
  } finally { await popup.close(); }
  const [refresh]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
    page.getByRole('link',{name:'refresh status',exact:true}).click({timeout:3000})]);
  if (page.url()!==at || refresh?.status()!==200 || refresh.request().method()!=='GET' ||
      await history.count()!==Number(reconnect) || await link.count() ||
      !await page.getByRole('button',{name:'Disconnect support account',exact:true}).isVisible())
    throw Error('Worker status was not refreshed');
  return {status:'ambiguous destination',path:agentPath,consent:task,
    methods:['POST','GET','GET'],requests:[303,200,200]};
}
