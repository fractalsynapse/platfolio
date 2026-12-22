import { createPrivateKey, randomUUID } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import { nativePublisherForAsset, runnerDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { runnerCapacity, nvidiaRunnerGpus } from './capacity.ts';
import { serverProxyImage } from './compose-proxy.ts';
import { atomicFile, jsonFile, loadManagedEngineConfiguration, loadRunnerContract, paths, secureDirectory } from './config.ts';
import { acceptedFleetUpdate, convergeFleetRunner, fleetUpdateToRun, verifiedRunnerUpdateBytes, type FleetUpdaterState } from './fleet-update.ts';
import { finishNativePublisherMigration, localNativePublishers, retireDirectArtifactGrant, retainEnrolledUpdater, retainGatewayForLegacy } from './native-publisher-migration.ts';
import { gatewayStatus, packagedGatewayUnit } from './gateway-supervisor.ts';
import { engineRequest, enrolledUpdateReader, FleetHttpError, fleetRunnerHttp } from './http.ts';
import { execute, installedRunner, runnerVersion, runsInstalledRunner } from './preflight.ts';

type Assignment = Model['SharedServerFleetUpdateAssignment'];
type Update = NonNullable<Model['SharedServerFleetObservation']['update']>;
type Native = Model['ServerRunnerNativePackage'];
const systemctl = '/usr/bin/systemctl';
const engineService = 'platfolio-server-engine.service';
const enrollmentService = 'platfolio-server-runner-enrollment.service';
const gatewayService = 'platfolio-server-gateway.service';
const data = paths.updater;

async function initialInstalledRelease(spec: SpecDocument, native: Native): Promise<FleetUpdaterState['installed']> {
  // Publisher migration runs the candidate as the updater before installing its package.
  const installed = await execute(installedRunner, ['--version'], { timeout: 10_000 });
  const version = /^platfolio-server-runner (\d+\.\d+\.\d+)$/.exec(installed.stdout.trim())?.[1];
  if (!version) throw new Error('The installed Server runner version could not be read');
  let proxyDigest = serverProxyImage.split('@')[1]!;
  if (version !== runnerVersion) {
    const proxy: unknown = JSON.parse(await engineRequest('/proxy'));
    if (!validateAgainst(spec, { $ref: '#/components/schemas/SharedServerFleetProxyObservation' }, proxy).ok) {
      throw new Error('The installed Server proxy could not be read');
    }
    proxyDigest = (proxy as Model['SharedServerFleetProxyObservation']).imageDigest;
  }
  return { native, release: { version, proxyDigest, integrationReleaseId: native.integrationReleaseId,
    bundleDigest: native.bundleDigest, nativeDescriptorDigest: native.descriptorDigest, protocol: native.protocol } };
}

/** Local root service. The issuer can assign verified packages but has no package-manager or shell endpoint. */
export async function updateFleetRunner(spec: SpecDocument) {
  if (process.getuid?.() !== 0) throw new Error('Use the host’s Server updater service');
  const config = await loadManagedEngineConfiguration();
  if (!config.fleetId || !config.runnerId || !config.bindingRevision ||
      !validateAgainst(spec, { $ref: '#/components/schemas/ServerRunnerNativePackage' }, config.native).ok) return;
  const initial = config.native as Native;
  const { settings } = config;
  const key = createPrivateKey({ key: Buffer.from(config.privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  const binding = { fleetId: config.fleetId, runnerId: config.runnerId, bindingRevision: config.bindingRevision };
  const http = fleetRunnerHttp(settings.api, spec, binding, key);

  await secureDirectory(data);
  const journal = join(data, 'state.json');
  const savedState = await readFile(journal, 'utf8').then(value => JSON.parse(value) as FleetUpdaterState, (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  let state: FleetUpdaterState = savedState ?? { generation: 0, installed: await initialInstalledRelease(spec, initial) };

  const origin = new URL(initial.artifact);
  origin.pathname = origin.pathname.split('/').slice(0, -2).join('/') + '/';
  const publishers = await localNativePublishers(settings.releaseKey, origin.href);
  const selected = await fleetUpdateToRun(state, async () => {
    const work = await http('getSharedServerFleetRunnerWork', 'work') as Model['SharedServerFleetRunnerWork'];
    return work.updateAssignment ? acceptedFleetUpdate(spec, work.updateAssignment, {
      ...binding, issuerKey: settings.jobKey, state,
    }, Date.now()) : undefined;
  });
  if (!selected) {
    if (!state.intent) await finishNativePublisherMigration(state.installed.release.version);
    return;
  }

  const assignment = selected;
  const readArtifact = enrolledUpdateReader(settings.api, binding, key, assignment.id);
  const observations = join(data, 'observation.json');
  const saved = await readFile(observations, 'utf8').then(value => JSON.parse(value) as { assignmentId: string; phase: Update; observation: Model['SharedServerFleetObservation']; key: string },
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
  let current = saved?.assignmentId === assignment.id ? saved : undefined;
  // The old bootstrap persisted its rejected first report before the issuer saw draining.
  if (!savedState && current?.phase.state === 'draining' && current.phase.sequence === 1 &&
      current.observation.artifactDigest === state.installed.native.artifactDigest &&
      current.observation.installedRelease.integrationReleaseId === state.installed.release.integrationReleaseId &&
      current.observation.installedRelease.version !== state.installed.release.version) {
    current = undefined;
  }

  const artifactPath = (pkg: Native) => join(data, pkg.artifactDigest.slice(7) + (pkg.platform.startsWith('debian-') ? '.deb' : '.rpm'));
  const sample = runnerCapacity('/var/lib', nvidiaRunnerGpus);
  async function report(update: Assignment, phase: Update['state']) {
    async function refresh(sequence: number) {
      // The runner sampler needs consecutive reads to measure CPU use.
      const capacity = await sample() ?? await new Promise<Model['ServerRunnerObservedCapacity'] | undefined>((resolve, reject) =>
        setTimeout(() => void sample().then(resolve, reject), 1250));
      if (!capacity) throw new Error('Host capacity measurement is unavailable');
      const proxy = JSON.parse(await engineRequest('/proxy')) as Model['SharedServerFleetProxyObservation'];
      const next: Update = { assignmentId: update.id, generation: update.generation, sequence, state: phase };
      const now = new Date().toISOString();
      current = { assignmentId: update.id, key: randomUUID(), phase: next, observation: {
        bindingRevision: binding.bindingRevision, observedAt: now, capacity, proxy,
        artifactDigest: state.installed.native.artifactDigest, installedRelease: state.installed.release, update: next,
      } };
      await jsonFile(observations, current);
    }
    if (current?.phase.state !== phase) await refresh((current?.phase.sequence ?? 0) + 1);
    const send = () => http('recordSharedServerFleetObservation', 'observations', current!.observation, current!.key);
    try {
      await send();
    } catch (error) {
      if (!(error instanceof FleetHttpError) || error.status !== 412) throw error;
      // First replay the original bytes. Refresh expired measurement evidence without advancing the event.
      await refresh(current!.phase.sequence);
      await send();
    }
  }

  async function install(pkg: Native) {
    const file = artifactPath(pkg);
    const contents = await readFile(file);
    if (runnerDigest(contents) !== pkg.artifactDigest) throw new Error('The retained native runner artifact was modified');
    const target = pkg.artifactDigest === assignment.nativePackage.artifactDigest ? assignment.desiredRelease : state.installed.release;
    const retainedGateway = target.version === '0.13.16' && await retainGatewayForLegacy();
    if (pkg.platform.startsWith('debian-')) await execute('/usr/bin/dpkg', ['--install', file], { timeout: 120_000 });
    else await execute('/usr/bin/rpm', ['--upgrade', '--replacepkgs', '--oldpackage', file], { timeout: 120_000 });
    const independentGateway = await access(packagedGatewayUnit).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    });
    if (!independentGateway) {
      if (retainedGateway) {
        if (!await waitForHealth(async () => (await gatewayStatus())?.legacyEngine === true)) {
          throw new Error('The retained gateway did not release the legacy certificate relay');
        }
      } else if (await execute(systemctl, ['is-active', '--quiet', gatewayService], { timeout: 5000 })
        .then(() => true, () => false)) {
        // A predecessor with an in-process gateway must be its sole controller.
        await execute(systemctl, ['stop', gatewayService], { timeout: 15_000 });
      }
      await execute(systemctl, ['restart', engineService], { timeout: 45_000 });
      // Legacy enrollment can cache a failed certificate check for five
      // minutes if it starts before the new engine has verified the proxy.
      if (!await waitForHealth(async () => (await proxyObservation())?.state === 'verified' &&
        await runsInstalledRunner(engineService))) throw new Error('The legacy Server engine did not verify its proxy');
      await execute(systemctl, ['restart', enrollmentService], { timeout: 45_000 });
    } else {
      await execute(systemctl, ['restart', engineService, enrollmentService], { timeout: 45_000 });
    }
  }

  function proxyObservation() {
    return engineRequest('/proxy').then(value => JSON.parse(value) as Model['SharedServerFleetProxyObservation'], () => undefined);
  }

  async function waitForHealth(check: () => Promise<boolean>) {
    const deadline = Date.now() + 90_000;
    do {
      if (await check()) return true;
      await wait(1000);
    } while (Date.now() < deadline);
    return false;
  }

  const result = await convergeFleetRunner(state, assignment, {
    save: async next => { await jsonFile(journal, next); state = next; },
    activeWrites: async () => (await engineRequest('/active')).trim() !== '{"busy":false}',
    retain: async pkg => {
      if (!nativePublisherForAsset(publishers, pkg.publisherKeyId, pkg.artifact)) throw new Error('The native package publisher is outside local trust.');
      const cached = await readFile(artifactPath(pkg)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (cached && runnerDigest(cached) === pkg.artifactDigest) return;
      await atomicFile(artifactPath(pkg), await verifiedRunnerUpdateBytes(pkg, publishers, readArtifact));
      await retireDirectArtifactGrant();
    },
    install,
    healthy: async installed => {
      const version = await execute(installedRunner, ['--version'], { timeout: 10_000 });
      if (version.stdout.trim() !== 'platfolio-server-runner ' + installed.release.version) return false;
      const nativeContract = await loadRunnerContract();
      if (nativeContract['x-design']?.runtimeContributions?.cli?.server) {
        const cli = await execute('/usr/bin/platfolio', ['--version'], { timeout: 10_000 });
        if (cli.stdout.trim() !== 'platfolio ' + installed.release.version) return false;
      }
      // Restart and proxy readback converge independently. Give the candidate
      // the existing readiness window if a service is still starting.
      return waitForHealth(async () => {
        const observation = await proxyObservation();
        return observation?.state === 'verified' && observation.imageDigest === installed.release.proxyDigest &&
          (await Promise.all([engineService, enrollmentService].map(runsInstalledRunner))).every(Boolean);
      });
    },
    report,
  });
  if (result === 'verified') {
    await retainEnrolledUpdater();
    await finishNativePublisherMigration(state.installed.release.version);
  }
}
