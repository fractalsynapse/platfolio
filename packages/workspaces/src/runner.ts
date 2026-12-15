import { workspaceDomainIsActive } from './domains.ts';
import type { Store } from '@platfolio/contracts';
import type { InstallationJournal } from '../../contracts/src/installation-journal.ts';
import type { InstallationCheckpointObserver } from '../../contracts/src/installation-provider.ts';

type JournalOperation = (observer: InstallationCheckpointObserver, beforeWrite: () => Promise<void>,
  checkpoint: (change: (row: InstallationJournal) => Partial<InstallationJournal>) => Promise<void>) => Promise<Pick<InstallationJournal, 'domains' | 'managedUpdateKey'> | void>;
const leaseMs = 120_000;
export const leaseDeadline = () => new Date(Date.now() + leaseMs).toISOString();
export const journalState = (row: InstallationJournal) => {
  if (row.removedAt) return 'removed';
  if (row.state === 'running' && Date.parse(row.leaseUntil) <= Date.now()) return 'failed';
  return row.state;
};

/** Run a provider operation behind durable, renewable journal ownership. */
export function runInstallation(store: Pick<Store, 'saveInstallationJournal'>, initial: InstallationJournal,
  active: Set<() => void>, operation: JournalOperation, apiOrigins?: Map<string, string>) {
  let journal = initial;
  let queue = Promise.resolve();
  let stopped = false;
  let updatedEnvironment: InstallationJournal['requested'][number] | undefined;
  const checkpoint = (change: (row: InstallationJournal) => Partial<InstallationJournal> = () => ({})) => {
    queue = queue.then(async () => {
      if (stopped || Date.parse(journal.leaseUntil) <= Date.now()) throw new Error('Launch lease expired');
      const next = { ...journal, ...change(journal), version: journal.version + 1, leaseUntil: leaseDeadline() };
      if (!await store.saveInstallationJournal(next)) throw new Error('Launch lease was superseded');
      journal = next;
    });
    return queue;
  };
  const step: InstallationCheckpointObserver['step'] = (label, state) => checkpoint((row) => ({
    events: [...row.events.slice(-99), { at: new Date().toISOString(), step: label, state }],
  }));
  const observer: InstallationCheckpointObserver = {
    step,
    project: (projectId) => checkpoint((row) => {
      if (row.projectId && row.projectId !== projectId) throw new Error('The provider reported a different project');
      return { projectId };
    }),
    environment: (name, origin) => checkpoint((row) => {
      const previous = row.environments.find((item) => item.name === name);
      const maintenance = row.maintenance;
      if (maintenance?.action === 'update') {
        if (maintenance.environment !== name || previous?.origin !== origin) throw new Error('The environment address changed');
        updatedEnvironment = name;
        return {};
      }
      if (!row.requested.includes(name) || previous) throw new Error('The provider reported an unexpected environment');
      const apiOrigin = apiOrigins?.get(name);
      return { environments: [...row.environments, { name, origin, ...(apiOrigin ? { apiOrigin } : {}), revision: row.revision }] };
    }),
    addresses: (name, providerOrigins) => checkpoint((row) => {
      const placed = row.environments.find((item) => item.name === name);
      if (!placed || placed.origin !== providerOrigins.site) throw new Error('The provider addresses do not match the verified environment');
      return { environments: row.environments.map((item) => item.name === name ? { ...item, providerOrigins } : item) };
    }),
  };
  const heartbeat = setInterval(() => void checkpoint().catch(stop), leaseMs / 4);
  heartbeat.unref();
  function stop() {
    stopped = true;
    clearInterval(heartbeat);
    active.delete(stop);
  }
  active.add(stop);
  void (async () => {
    try {
      const evidence = await operation(observer, () => checkpoint(), checkpoint);
      await queue;
      if (initial.maintenance?.action === 'wipe') {
        await checkpoint(() => ({ state: 'ready', removedAt: new Date().toISOString(), maintenance: undefined, environments: [],
          domains: [], managedFirstSignIn: [], bootstrapDisclosure: undefined, managedUpdateKey: undefined }));
      } else {
        const update = initial.maintenance;
        if (!journal.projectId || !journal.requested.every((name) => journal.environments.some((item) => item.name === name)) ||
            (update?.action === 'update' && updatedEnvironment !== update.environment)) {
          throw new Error('The hosting operation did not verify its target');
        }
        await checkpoint((row) => ({
          ...evidence, state: 'ready', maintenance: undefined,
          ...(update?.action === 'update' && update.packageReleaseId ? { packageReleaseId: update.packageReleaseId } : {}),
          ...(update?.action === 'update' ? { environments: row.environments.map((item) =>
            item.name === update.environment ? { ...item, revision: update.revision } : item),
            ...(row.domains ? { domains: row.domains.map((domain) => ({ ...domain, canonical: workspaceDomainIsActive(domain), identityVerified: false })) } : {}) } : {}),
        }));
      }
    } catch {
      // A rejected provider result can leave accepted resources. Preserve their checkpoints.
      try {
        await step(journal.events.at(-1)?.step ?? 'Start launch', 'FAILED');
        await checkpoint(() => ({ state: 'failed' }));
      } catch {
        // A lost checkpoint leaves the journal fenced until its lease expires.
      }
    } finally {
      stop();
    }
  })();
}
