import type { Page } from '@playwright/test';
import { isDeepStrictEqual } from 'node:util';
import type { World } from '../../../fixtures/entities/world.ts';

// Two historical workspace entry points share the pending record. The
// feedback launcher also starts on the exact verified app document.
const pending=[
  'dashboard-teams-fractalsynapse-spokes-product-engineering-domains-manual-dns-528079d5',
  'dashboard-teams-fractalsynapse-spokes-studio-sandbox-domains-d3b10720',
];
const ready=[
  'dashboard-teams-fractalsynapse-apps-workbench-environments-staging-domains-feedback-draft-79fffe72',
  'dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-domains-verified-ff0e257a',
];

export function domainMatches(id:string,matches:string[]) {
  return isDeepStrictEqual(matches,pending.includes(id)?pending:id===ready[1]?ready:[id]);
}

export function domainTrace(workspace:boolean,trace:string[]) {
  const read=workspace?'GET listSpokeDomains 200  ':'GET listDomains 200  ';
  return isDeepStrictEqual(trace.filter(t=>!t.startsWith('GET ') || / (?:list(?:Spoke)?Domains|getOperation) /.test(t)),
    workspace?[read,read,'POST probeSpokeDomain 202 domainId ','GET getOperation 202  ',read,read]:[read,read,read]);
}

export async function checkPending(page:Page,world:World,id:string) {
  const records=page.getByRole('list',{name:'Required DNS records',exact:true});
  if (world.scenario!==(id===pending[0]?'domains-workspace-manual':'domains-workspace-records') ||
      !pending.includes(id) || await records.getByRole('listitem').count()!==2 ||
      !await page.locator('[data-domain-probe="record-studio.example.test"][data-domain-pending=true]').isVisible())
    throw Error('Wrong workspace DNS context');
  for (const [name,value] of [['CNAME value for studio','studio.host.example'],
      ['TXT value for _verify','platfolio-verification-example']] as const) {
    const button=records.getByRole('button',{name:'Copy '+name,exact:true});
    if (!await button.isVisible() || !await button.isEnabled() ||
        await button.evaluate(el=>document.getElementById(el.getAttribute('data-copy-text')!)?.textContent)!==value)
      throw Error('Incorrect record for '+name);
  }
}

export function domainResult(world:World,phase:'issuing'|'ready') {
  const {items,workspace}=world.domains;
  const row=items[0];
  const verified=phase==='ready';
  const operations=[...world.deployments.operations.values()].filter(op=>op.action==='probe_workspace_domain');
  const probe=operations[0];
  return items.length===1 && row?.hostname===(workspace?'studio.example.test':'preview.studio.example') &&
    row.service===(workspace?'site':'web') && row.dns==='verified' &&
    row.https===(verified?'ready':'pending') && row.endpoint===(verified?'verified':'pending') &&
    row.records.length===2 && row.records.every(record=>record.status==='verified') &&
    (workspace ? operations.length===1 && probe?.state==='succeeded' && probe.scope.teamId==='fractalsynapse' &&
      probe.scope.spokeId==='studio-sandbox' && row.identityVerified===verified :
      !operations.length && world.domains.mode===(verified?'reachable':'issuing'));
}
