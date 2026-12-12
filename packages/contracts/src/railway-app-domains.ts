import { get } from 'node:https';
import type { AppDomainCommand, ObservedAppDomains } from './app-domain.ts';
import { customHostname, railwayServiceDomains, readRailwayCustomDomain } from './railway-domains.ts';

export const railwayIngress = (value: string) => /^[a-z0-9-]+\.up\.railway\.app$/.test(value);

function probeEndpoint(ingress: string, hostname: string, path = '/'): Promise<boolean> {
  return new Promise((resolve) => {
    get('https://' + ingress + path, {
      servername: hostname, headers: { host: hostname }, signal: AbortSignal.timeout(3500), agent: false,
    }, (response) => {
      response.destroy();
      resolve(Boolean(response.statusCode && response.statusCode >= 200 && response.statusCode < 300));
    }).once('error', () => resolve(false));
  });
}

export function appDomainReadinessProbe(readinessPath?: string, probe = probeEndpoint): typeof probeEndpoint {
  return (ingress, hostname, path) => probe(ingress, hostname, path ?? readinessPath);
}

export async function observeRailwayAppDomains(driver: ReturnType<typeof railwayServiceDomains>, command: AppDomainCommand,
  port: number, ingress: string | undefined, verifyDeployment: () => Promise<boolean>, probe = probeEndpoint,
  certificate: 'issued' | 'pending' | 'failed' = 'pending'): Promise<ObservedAppDomains> {
  const result = (outcome: ObservedAppDomains['outcome'], domains: ObservedAppDomains['domains'] = []): ObservedAppDomains =>
    ({ outcome, domains, observedAt: new Date().toISOString(), ...(ingress && railwayIngress(ingress) ?
      { address: { url: 'https://' + ingress, https: certificate === 'issued' ? 'ready' : certificate } } : {}) });
  if (command.action === 'health') {
    if (!ingress || !railwayIngress(ingress) || !await verifyDeployment()) return result('changed');
    if (certificate !== 'issued') return result('unconfirmed');
    const passing = await probe(ingress, ingress, command.path);
    if (!await verifyDeployment()) return result('changed');
    return { ...result('observed'), endpoint: passing ? 'verified' : 'failed' };
  }
  if (command.action !== 'list') {
    if (customHostname(command.hostname) !== command.hostname || !await verifyDeployment()) return result('changed');
    const guard = async () => {
      if (!await verifyDeployment()) throw new Error('The reviewed Railway deployment changed');
    };
    try {
      const change = command.action === 'attach' ? await driver.attach(command.hostname, port, guard) :
        await driver.detach(command.hostname, guard, command.domainId);
      if (change.outcome === 'not-available') return result('not-available');
      if (change.outcome === 'conflict') return result('changed');
    } catch { return result('unconfirmed'); }
  }
  const live = await verifyDeployment();
  const domains = await Promise.all((await driver.list()).filter(({ id, domain }) => id &&
    customHostname(domain) === domain).slice(0, 100).map(async (raw): Promise<ObservedAppDomains['domains'][number]> => {
    const domain = readRailwayCustomDomain(raw);
    const endpoint = domain.dnsStatus !== 'verified' || domain.certificateStatus !== 'issued' ||
      !live || !ingress || !railwayIngress(ingress) ? 'pending'
      : await probe(ingress, domain.host) ? 'verified' : 'failed';
    return { ...domain, id: raw.id!, endpoint };
  }));
  return result('observed', domains);
}
