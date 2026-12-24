import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Context } from 'cordis';
import {
  admissibleIntegration, effectiveIntegration, integrationScopeKey,
  type IntegrationRelease, type IntegrationRevision, type IntegrationScope, type IntegrationState, type IntegrationSwitch, type IntegrationSwitchResult,
} from '../../contracts/src/integration-state.ts';
import { marketplaceCatalogCapability, type RuntimeIntegrationCapability, type IntegrationPackageArtifact } from '../../contracts/src/runtime-integration.ts';
import type { MarketplaceCatalogContext } from '../../contracts/src/marketplace-catalog-provider.ts';
import type { PluginProcess, PluginRole } from '../../contracts/src/plugin-profile.ts';

type Target = { role: PluginRole; process: PluginProcess };
type Bindings = Readonly<Partial<Record<RuntimeIntegrationCapability, object>>>;
type RevisionRef = {
  scope: IntegrationScope; package: string; revision: number; releaseId: string; changeId: string; installationRole: 'hub' | 'spoke';
};
interface MountInput {
  revision: RevisionRef;
  artifact: IntegrationPackageArtifact;
  target: Target;
  capabilities: RuntimeIntegrationCapability[];
}
type Mount = { bindings: Bindings; dispose(): Promise<void> };

export interface IntegrationDriver {
  available(artifact?: IntegrationPackageArtifact, scope?: IntegrationScope): Promise<boolean>;
  start(input: MountInput): Promise<Mount>;
}
export type RuntimeIntegrationDrivers = {
  trusted: Partial<Record<PluginProcess, IntegrationDriver>>;
  sandbox: Partial<Record<PluginProcess, IntegrationDriver>>;
};
type ChangeResult = IntegrationSwitchResult | { kind: 'unavailable' };

function sameRevision(a: IntegrationRevision, b: IntegrationRevision | undefined) {
  return a.changeId === b?.changeId && a.revision === b.revision;
}

function digest(bundle: Uint8Array) {
  return 'sha256:' + createHash('sha256').update(bundle).digest('hex');
}

function mountsFor(artifact: IntegrationPackageArtifact, role: 'hub' | 'spoke', includeOptional = false) {
  const processes = new Map<PluginProcess, RuntimeIntegrationCapability[]>();
  const required = new Set<PluginProcess>();
  for (const capability of artifact.evidence.manifest.platfolioIntegration.capabilities) {
    for (const target of capability.targets) {
      if (target.role !== role) continue;
      if (!target.optional) required.add(target.process);
      const selected = processes.get(target.process) ?? [];
      selected.push(capability.name);
      processes.set(target.process, selected);
    }
  }
  if (!includeOptional) for (const process of processes.keys()) if (!required.has(process)) processes.delete(process);
  return processes;
}

type Mounted = {
  promise: Promise<Mount>;
  users: number;
  retired: boolean;
  idle?: ReturnType<typeof setTimeout>;
};

export function runtimeIntegrations(state: IntegrationState, drivers: RuntimeIntegrationDrivers, onDisposalFailure: () => void,
  acceptsProductContribution?: (artifact: IntegrationPackageArtifact) => boolean,
  acceptsCandidate?: (candidate: NonNullable<IntegrationRelease['candidate']>) => boolean) {
  const mounted = new Map<string, Mounted>();
  const targetKey = (revision: RevisionRef, process: PluginProcess) =>
    JSON.stringify([integrationScopeKey(revision.scope), revision.changeId, process]);

  function retire(key: string, entry: Mounted) {
    if (mounted.get(key) === entry) mounted.delete(key);
    if (entry.idle) clearTimeout(entry.idle);
    if (entry.retired) return;
    entry.retired = true;
    if (!entry.users) void entry.promise.then(mount => mount.dispose().catch(onDisposalFailure), () => undefined);
  }
  function release(key: string, entry: Mounted) {
    if (--entry.users !== 0) return;
    if (entry.retired) void entry.promise.then(mount => mount.dispose().catch(onDisposalFailure), () => undefined);
    else entry.idle = setTimeout(() => retire(key, entry), 60_000).unref();
  }

  function acquire(revision: RevisionRef, artifact: IntegrationPackageArtifact, process: PluginProcess,
    capabilities: RuntimeIntegrationCapability[], trusted: boolean) {
    const key = targetKey(revision, process);
    let entry = mounted.get(key);
    if (!entry) {
      const driver = (trusted ? drivers.trusted : drivers.sandbox)[process];
      if (!driver) throw new Error('The integration runner is unconfigured');
      const promise = driver.start({ revision, artifact, target: { role: revision.installationRole, process }, capabilities });
      entry = { promise, users: 0, retired: false };
      mounted.set(key, entry);
      const candidate = entry;
      void promise.catch(() => { if (mounted.get(key) === candidate) mounted.delete(key); });
    }
    if (entry.idle) { clearTimeout(entry.idle); delete entry.idle; }
    entry.users++;
    return { key, entry };
  }
  async function readArtifact(releaseId: string) {
    const artifact = await state.artifact(releaseId);
    if (!artifact || digest(artifact.bundle) !== artifact.evidence.bundleDigest) throw new Error('The retained integration bundle failed verification');
    return artifact;
  }
  function grantsProductAuthority(artifact: IntegrationPackageArtifact, trusted: boolean) {
    return !artifact.evidence.manifest.platfolioIntegration.productContribution ||
      trusted && (acceptsProductContribution?.(artifact) ?? true);
  }
  function scopedCandidate(release: IntegrationRelease | undefined, role: 'hub' | 'spoke', scope?: IntegrationScope): boolean {
    const candidate = release?.candidate;
    return Boolean(candidate && role === 'hub' && scope?.kind === 'team' && scope.teamId === candidate.teamId &&
      acceptsCandidate?.(candidate) === true);
  }
  async function trustedRelease(releaseId: string, role: 'hub' | 'spoke', scope?: IntegrationScope) {
    const release = await state.release(releaseId);
    if (release?.candidate) return scopedCandidate(release, role, scope) && await state.candidateAdmission(releaseId);
    return (await state.publication(releaseId))?.placement === 'hub_and_spokes';
  }
  function retireRevision(revision: IntegrationRevision) {
    for (const process of new Set([...Object.keys(drivers.trusted), ...Object.keys(drivers.sandbox)])) {
      const key = targetKey(revision, process as PluginProcess);
      const entry = mounted.get(key);
      if (entry) retire(key, entry);
    }
  }

  return {
    async available(role: 'hub' | 'spoke', releaseId: string, scope?: IntegrationScope) {
      const release = await state.release(releaseId);
      const scoped = scopedCandidate(release, role, scope);
      if (release?.candidate && !scoped) return false;
      const [artifact, trusted] = await Promise.all([readArtifact(releaseId), trustedRelease(releaseId, role, scope)]);
      if (!grantsProductAuthority(artifact, trusted)) return false;
      const targets = mountsFor(artifact, role);
      const selected = trusted ? drivers.trusted : drivers.sandbox;
      return targets.size > 0 && (await Promise.all([...targets.keys()].map(async process => {
        return await selected[process]?.available(artifact, scope).catch(() => false) ?? false;
      }))).every(Boolean);
    },
    async change(change: IntegrationSwitch, authorize?: () => Promise<boolean>): Promise<ChangeResult> {
      const existing = await state.applied(change);
      if (existing) return { kind: 'replayed', revision: existing };
      const previous = await state.current(change.scope, change.package);
      if ((previous?.revision ?? 0) !== change.expectedRevision) return { kind: 'stale' };
      const retained: Array<ReturnType<typeof acquire>> = [];
      let result: ChangeResult = { kind: 'unavailable' };
      try {
        if (change.action !== 'disable') {
          const [artifact, publication] = await Promise.all([readArtifact(change.releaseId), state.publication(change.releaseId)]);
          const selected = await state.release(change.releaseId);
          const candidateAdmitted = Boolean(scopedCandidate(selected, change.installationRole, change.scope) &&
            await state.candidateAdmission(change.releaseId));
          if (!selected || artifact.evidence.manifest.name !== change.package ||
              !admissibleIntegration(change.installationRole, change.scope, selected, publication, candidateAdmitted)) {
            return { kind: 'inadmissible' };
          }
          const trusted = candidateAdmitted || publication?.placement === 'hub_and_spokes';
          if (!grantsProductAuthority(artifact, trusted)) return { kind: 'inadmissible' };
          const revision: RevisionRef = { ...change, revision: change.expectedRevision + 1 };
          try {
            for (const [process, capabilities] of mountsFor(artifact, change.installationRole)) {
              retained.push(acquire(revision, artifact, process, capabilities, trusted));
            }
            await Promise.all(retained.map(({ entry }) => entry.promise));
          } catch {
            return result;
          }
        }
        if (authorize && !await authorize()) return { kind: 'stale' };
        result = await state.switch(change);
        if (result.kind === 'changed' && previous) retireRevision(previous);
        return result;
      } finally {
        for (const { key, entry } of retained) {
          if (result.kind !== 'changed' && result.kind !== 'replayed') retire(key, entry);
          release(key, entry);
        }
      }
    },
    async use<T>(scope: IntegrationScope, name: string, process: PluginProcess, capability: RuntimeIntegrationCapability,
      invoke: (binding: object, pin: IntegrationRevision & { bundleDigest: string }) => Promise<T>,
      recorded?: { scope: IntegrationScope; revision: number; bundleDigest: string }) {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (recorded && integrationScopeKey(scope) !== integrationScopeKey(recorded.scope) &&
            !(scope.kind === 'platform' && recorded.scope.kind === 'workspace')) return;
        const pin = recorded ? await state.recorded(recorded.scope, name, recorded.revision) : await effectiveIntegration(state, scope, name);
        if (!pin || pin.state !== 'enabled') return;
        const selected = await state.release(pin.releaseId);
        if (selected?.candidate && !scopedCandidate(selected, pin.installationRole, scope)) return;
        const [artifact, trusted] = await Promise.all([readArtifact(pin.releaseId), trustedRelease(pin.releaseId, pin.installationRole, scope)]);
        if (!recorded && !grantsProductAuthority(artifact, trusted)) return;
        if (!recorded && pin.installationRole === 'hub' && !trusted ||
            recorded && recorded.bundleDigest !== artifact.evidence.bundleDigest) return;
        const capabilities = mountsFor(artifact, pin.installationRole, true).get(process);
        if (!capabilities?.includes(capability)) return;
        const { key, entry } = acquire(pin, artifact, process, capabilities, trusted || pin.installationRole === 'hub');
        try {
          const mount = await entry.promise;
          if (!recorded && !sameRevision(pin, await effectiveIntegration(state, scope, name))) continue;
          if (!recorded && pin.installationRole === 'hub' && !await trustedRelease(pin.releaseId, pin.installationRole, scope)) return;
          const binding = mount.bindings[capability];
          if (!binding) return;
          return await invoke(binding, { ...pin, bundleDigest: artifact.evidence.bundleDigest });
        } finally {
          release(key, entry);
        }
      }
    },
    close() { for (const [key, entry] of mounted) retire(key, entry); },
  };
}

/** Call this driver only for a release whose trusted attestation has been verified by the hub. */
type IntegrationManifest = IntegrationPackageArtifact['evidence']['manifest'];
export function cordisIntegrationDriver(
  catalogContext?: (manifest: IntegrationManifest, scope?: IntegrationScope) => MarketplaceCatalogContext | undefined,
  prepareCatalog?: (manifest: IntegrationManifest, scope: IntegrationScope) => Promise<void>,
): IntegrationDriver {
  return {
    async available(artifact, scope) {
      const manifest = artifact?.evidence.manifest;
      return !manifest?.platfolioIntegration.marketplaceCatalog || Boolean(catalogContext?.(manifest, scope));
    },
    async start(input) {
      if (digest(input.artifact.bundle) !== input.artifact.evidence.bundleDigest) {
        throw new Error('The retained integration bundle failed verification');
      }
      const directory = await mkdtemp(join(tmpdir(), 'platfolio-integration-runtime-'));
      const ctx = new Context();
      const entry = join(directory, 'index.mjs');
      let fiber: ReturnType<Context['plugin']> | undefined;
      try {
        await writeFile(entry, input.artifact.bundle, { flag: 'wx', mode: 0o600 });
        const { default: factory } = await import(pathToFileURL(entry).href) as { default?: (context?: MarketplaceCatalogContext) => unknown };
        if (typeof factory !== 'function') throw new Error('Integration factory is missing');
        let bindings: Bindings = {};
        fiber = ctx.plugin(async () => {
          const manifest = input.artifact.evidence.manifest;
          const catalog = manifest.platfolioIntegration.marketplaceCatalog ? catalogContext?.(manifest, input.revision.scope) : undefined;
          if (manifest.platfolioIntegration.marketplaceCatalog && !catalog) throw new Error('Catalog settings are unavailable');
          if (catalog) await prepareCatalog?.(manifest, input.revision.scope);
          const contribution = await factory(catalog);
          if (!contribution || typeof contribution !== 'object') throw new Error('Missing integration bindings');
          const selected = contribution as Bindings;
          for (const capability of input.capabilities) {
            const binding = selected[capability];
            if (!binding || typeof binding !== 'object') throw new Error('Missing ' + capability + ' binding');
            if (capability === marketplaceCatalogCapability && typeof (binding as { handle?: unknown }).handle !== 'function') {
              throw new Error('Missing catalog request handler');
            }
          }
          bindings = Object.fromEntries(input.capabilities.map(capability => [capability, selected[capability]]));
          const lifecycle = contribution as { ready?: (target: Target) => Promise<void>; dispose?: () => Promise<void> };
          try {
            await lifecycle.ready?.(input.target);
          } catch (error) {
            await lifecycle.dispose?.();
            throw error;
          }
          return () => lifecycle.dispose?.();
        });
        await fiber;
        return { bindings, async dispose() {
          try { await fiber?.dispose(); }
          finally { await rm(directory, { recursive: true, force: true }); }
        } };
      } catch (error) {
        try { await fiber?.dispose(); }
        finally { await rm(directory, { recursive: true, force: true }); }
        throw error;
      }
    },
  };
}
