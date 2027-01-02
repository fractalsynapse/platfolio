import { admittedSpokePackage } from './spoke-packages.ts';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { InstallationJournal } from '../../contracts/src/installation-journal.ts';
import { workspaceServiceAddress } from './domains.ts';
import { readInstallationSetupStatus } from '../../contracts/src/installation-setup-status.ts';

type Spoke = components['schemas']['Spoke'];

export function presentSpoke(row: InstallationJournal): Spoke {
  const site = workspaceServiceAddress(row, 'site')?.url;
  const state = row.state === 'ready' || row.maintenance?.action === 'domain' ? 'succeeded' : row.state === 'failed' ? 'failed'
    : Date.parse(row.leaseUntil) <= Date.now() ? 'uncertain' : 'applying';
  return {
    id: row.id, name: row.name, packageReleaseId: row.packageReleaseId!, state, launchOperationId: row.id,
    ...(site ? { site } : {}),
    evidence: row.events.map(({ at, step, state }) => ({ source: 'provider', freshness: 'current', observedAt: at,
      result: state === 'READY' ? 'verified' : state === 'FAILED' ? 'failed' : 'pending', reference: step })),
  };
}

export function spokeDirectory(store: Pick<Store, 'readWorkspaceLogos' | 'readTeamSpokeJournals' | 'readWorkspaceReview' | 'listMarketplaceInstallations' | 'spokePackages'>, siteOrigin: string, marketplaceEnabled = false, request: typeof fetch = fetch, serverSpokes?: (team: string, person: string, id?: string) => Promise<Spoke[]>) {
  async function branded(teamId: string, personId: string, items: Spoke[]) {
    const rows = await store.readWorkspaceLogos(teamId, personId, items.map(item => item.id));
    const logos = new Map(rows.map(row => [row.id, row]));
    return items.map(item => {
      const row = logos.get(item.id);
      return row ? { ...item, logoRevision: row.revision, ...(row.logo && { logo: row.logo }) } : item;
    });
  }
  async function active(personId: string, teamId: string, id: string) {
    const records = await store.readTeamSpokeJournals(teamId, personId);
    if (!records) return false;
    const row = records.find(r => r.id === id);
    if (row) return row.maintenance?.action !== 'wipe';
    return !!(await serverSpokes?.(teamId, personId, id))?.some(item => item.id === id);
  }
  return {
    active,
    async list(personId: string, teamId: string, query: Record<string, unknown>) {
      const records = await store.readTeamSpokeJournals(teamId, personId);
      if (!records) return;
      const items = [...records.map(presentSpoke), ...await serverSpokes?.(teamId, personId) ?? []].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      const page = paginateById(items, typeof query.limit === 'number' ? query.limit : 30,
        typeof query.cursor === 'string' ? query.cursor : undefined, ['spoke-directory', teamId, personId]);
      return { ...page, items: await branded(teamId, personId, page.items) };
    },
    async get(personId: string, teamId: string, id: string) {
      const row = (await store.readTeamSpokeJournals(teamId, personId, id))?.find((candidate) => candidate.id === id);
      if (!row) {
        const server = (await serverSpokes?.(teamId, personId, id))?.find(item => item.id === id);
        return server && (await branded(teamId, personId, [server]))[0];
      }
      const spoke = (await branded(teamId, personId, [presentSpoke(row)]))[0]!;
      const production = row.environments.find(({ name }) => name === 'production');
      const [operation, links, setup, admission] = await Promise.all([
        row.updateOperationId ? store.readWorkspaceReview(row.updateOperationId, personId) : undefined,
        marketplaceEnabled && row.projectId ? store.listMarketplaceInstallations(teamId) : undefined,
        row.personId === personId && row.managedFirstSignIn?.includes('production') && production?.apiOrigin
          ? readInstallationSetupStatus(production.apiOrigin, request).catch(() => undefined) : undefined,
        row.packageReleaseId?.startsWith('spoke-custom-') ? store.spokePackages.read(teamId, row.packageReleaseId, true) : undefined,
      ]);
      const evidence = [...(spoke.evidence ?? [])];
      if ((row.removedAt || row.maintenance?.action === 'wipe') && row.updateOperationId) {
        evidence.push({ source: 'platfolio', freshness: 'current', reference: row.removedAt ? 'Workspace removal verified' : 'Workspace removal in progress',
          result: row.removedAt ? 'verified' : 'pending',
          link: { rel: 'workspace-removal', label: 'Removal progress', href: new URL('/dashboard/operations/' + row.updateOperationId, siteOrigin).href } });
      }
      if (operation?.operation) {
        const domain = 'kind' in operation.document && operation.document.kind === 'domain';
        const removing = 'kind' in operation.document && operation.document.kind === 'workspace-removal';
        if (!removing) evidence.push({ source: 'platfolio', freshness: 'current', reference: domain ? 'Domain setup' : 'Workspace update',
          link: { rel: domain ? 'workspace-domain' : 'workspace-update', label: domain ? 'Domain progress' : 'Update progress',
            href: new URL('/dashboard/operations/' + row.updateOperationId, siteOrigin).href } });
      }
      if (links?.some((link) => link.installationId === row.projectId && link.state === 'disconnected')) {
        evidence.push({ source: 'platfolio', freshness: 'current', result: 'verified', reference: 'marketplace-disconnected' });
      }
      if (setup?.smtpRequired && !setup.temporaryPasswordActive) {
        evidence.push({ source: 'platfolio', freshness: 'current', result: 'verified', reference: 'first-sign-in-password-retired' });
      }
      const packageEvidence = admission && admittedSpokePackage(admission).release.buildEvidence;
      return { ...spoke, ...(packageEvidence ? { spokePackage: packageEvidence } : {}), evidence: evidence.slice(-100) };
    },
  };
}
