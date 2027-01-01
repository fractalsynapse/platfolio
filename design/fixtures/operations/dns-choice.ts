import type {World} from '../entities/world.ts';
import {domains} from './domains.ts';

export const dnsPath='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains';
function ownsZone(w:World) {
  return w.installation.role==='spoke' && w.session?.installationId===w.installation.id &&
    w.teams.some(team=>team.id==='product-engineering' && team.role==='owner') &&
    w.scenario.startsWith('domains-') && !w.domains.workspace && w.domains.hostname==='preview.studio.example';
}

// Local provider observations never grant production access. Consume each observation once.
export function observeZone(w:World,event:string) {
  const dns=w.domains;
  if (!ownsZone(w) || dns.observation) return false;
  if (dns.provider==='Secondary DNS') {
    if (event!=='secondary-delegated' || dns.mode!=='delegation' || dns.items.length!==1 ||
        dns.items[0]?.hostname!==dns.hostname || dns.items[0]?.dns!=='pending') return false;
    dns.observation=event;
    return true;
  }
  if (dns.provider!=='Cloudflare') return false;
  const expected:Record<string,string>={
    'wrong-zone':'zone-reselected', needed:'consent-requested',failed:'zone-recovered',
    authorize:'zone-authorized',delegation:'delegation-verified',
  };
  if (event!==expected[dns.mode] || dns.items.length!==1 || dns.items[0]?.hostname!==dns.hostname) return false;
  dns.observation=event;
  return true;
}

export function submitChoice(w:World,path:string,form:URLSearchParams) {
  const dns=w.domains;
  if (path!==dnsPath || !ownsZone(w) || form.getAll('dns').length!==1 ||
      [...form.keys()].some(key=>key!=='dns' && key!=='provider')) return false;
  const command=form.get('dns');
  const selecting=['choose','manual','switch'].includes(dns.mode);
  const candidate=form.get('provider');
  if (selecting ? form.getAll('provider').length!==1 || !['Cloudflare','Secondary DNS'].includes(candidate!) : form.has('provider')) return false;
  let next='';
  if (command==='review') {
    if (selecting) next='review';
    else if (['zone-reselected','consent-requested'].includes(dns.observation??'')) next='authorize';
    else if (['zone-recovered','zone-authorized'].includes(dns.observation??'')) next='provider-review';
    else if (dns.mode==='missing') next='choose';
  } else if (command==='verified' && dns.mode==='delegation' && dns.observation==='delegation-verified')
    next='managed';
  else if (command==='verified' && dns.mode==='delegation' && dns.provider==='Secondary DNS' && dns.observation==='secondary-delegated')
    next='changed';
  else if (command==='delegation' && ['provider-review','review'].includes(dns.mode)) next='delegation';
  else if (['verified','managed','changed'].includes(dns.mode) && (command==='switch'||command==='return')) next=command;
  else if (command==='manual' && !['verified','managed','changed','manual'].includes(dns.mode)) next='manual';
  if (!next) return false;
  dns.history.push([dns.mode,dns.provider,dns.observation??'local',command,next].join(':'));
  dns.observation=undefined;
  dns.mode=next;
  if (candidate && command==='review') dns.provider=candidate;
  if (next!=='switch' && next!=='return') dns.items=domains('domains-'+next).items;
  return true;
}
