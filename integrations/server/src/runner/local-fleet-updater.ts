import { createPrivateKey, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import { runnerDigest, runnerFingerprint, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { runnerCapacity, nvidiaRunnerGpus } from './capacity.ts';
import { serverProxyImage } from './compose-proxy.ts';
import { atomicFile, jsonFile, loadManagedEngineConfiguration, paths, secureDirectory } from './config.ts';
import { acceptedFleetUpdate, convergeFleetRunner, verifiedRunnerUpdateBytes, type FleetUpdaterState } from './fleet-update.ts';
import { engineRequest, fleetRunnerHttp } from './http.ts';
import { execute, runnerVersion } from './preflight.ts';

type Assignment = Model['SharedServerFleetUpdateAssignment'];
type Update = NonNullable<Model['SharedServerFleetObservation']['update']>;
type Native = Model['ServerRunnerNativePackage'];
const systemctl = '/usr/bin/systemctl';
const services = ['platfolio-server-engine.service', 'platfolio-server-runner-enrollment.service'];
const data = paths.updater;

/** Local root service. The issuer can assign verified packages but has no package-manager or shell endpoint. */
export async function updateFleetRunner(spec: SpecDocument) {
  if (process.getuid?.() !== 0) throw new Error('Use the host’s Server updater service');
  const config = await loadManagedEngineConfiguration();
  if (!config.fleetId || !config.bindingRevision ||
      !validateAgainst(spec, { $ref: '#/components/schemas/ServerRunnerNativePackage' }, config.native).ok) return;
  const initial = config.native as Native;
  const { settings } = config;
  const key = createPrivateKey({ key: Buffer.from(config.privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  const binding = { fleetId: config.fleetId, runnerId: config.targetId, bindingRevision: config.bindingRevision };
  const http = fleetRunnerHttp(settings.api, spec, binding, key);

  await secureDirectory(data);
  const journal = join(data, 'state.json');
  let state: FleetUpdaterState = await readFile(journal, 'utf8').then(value => JSON.parse(value) as FleetUpdaterState, (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return { generation: 0, installed: { native: initial, release: {
      integrationReleaseId: initial.integrationReleaseId, version: runnerVersion, bundleDigest: initial.bundleDigest,
      nativeDescriptorDigest: initial.descriptorDigest, proxyDigest: serverProxyImage.split('@')[1]!, protocol: initial.protocol,
    } } } satisfies FleetUpdaterState;
  });

  const origin = new URL(initial.artifact);
  origin.pathname = origin.pathname.split('/').slice(0, -2).join('/') + '/';
  const publishers = [{ id: 'ed25519-' + runnerFingerprint(settings.releaseKey).slice(7), origin: origin.href, key: settings.releaseKey }];
  const work = await http('getSharedServerFleetRunnerWork', 'work') as Model['SharedServerFleetRunnerWork'];
  const assignment = state.outcome?.assignment ?? (work.updateAssignment && acceptedFleetUpdate(spec, work.updateAssignment, {
    ...binding, issuerKey: settings.jobKey, state,
  }, Date.now()));
  if (!assignment) return;

  const observations = join(data, 'observation.json');
  const saved = await readFile(observations, 'utf8').then(value => JSON.parse(value) as { assignmentId: string; phase: Update; observation: Model['SharedServerFleetObservation']; key: string },
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
  let current = saved?.assignmentId === assignment.id ? saved : undefined;

  const artifactPath = (pkg: Native) => join(data, pkg.artifactDigest.slice(7) + (pkg.platform.startsWith('debian-') ? '.deb' : '.rpm'));
  const sample = runnerCapacity('/var/lib', nvidiaRunnerGpus);
  async function report(update: Assignment, phase: Update['state']) {
    if (current?.phase.state !== phase) {
      // The runner sampler needs consecutive reads to measure CPU use.
      const capacity = await sample() ?? await new Promise<Model['ServerRunnerObservedCapacity'] | undefined>((resolve, reject) =>
        setTimeout(() => void sample().then(resolve, reject), 1250));
      if (!capacity) throw new Error('Host capacity measurement is unavailable');
      const proxy = JSON.parse(await engineRequest('/proxy')) as Model['SharedServerFleetProxyObservation'];
      const next: Update = { assignmentId: update.id, generation: update.generation, sequence: (current?.phase.sequence ?? 0) + 1, state: phase };
      const now = new Date().toISOString();
      current = { assignmentId: update.id, key: randomUUID(), phase: next, observation: {
        bindingRevision: binding.bindingRevision, observedAt: now, capacity, proxy: { ...proxy, state: 'verified' },
        artifactDigest: state.installed.native.artifactDigest, installedRelease: state.installed.release, update: next,
      } };
      await jsonFile(observations, current);
    }
    await http('recordSharedServerFleetObservation', 'observations', current.observation, current.key);
  }

  async function install(pkg: Native) {
    const file = artifactPath(pkg);
    const contents = await readFile(file);
    if (runnerDigest(contents) !== pkg.artifactDigest) throw new Error('The retained native runner artifact was modified');
    if (pkg.platform.startsWith('debian-')) await execute('/usr/bin/dpkg', ['--install', file], { timeout: 120_000 });
    else await execute('/usr/bin/rpm', ['--upgrade', '--replacepkgs', '--oldpackage', file], { timeout: 120_000 });
    await execute(systemctl, ['restart', ...services], { timeout: 45_000 });
  }

  await convergeFleetRunner(state, assignment, {
    save: async next => { await jsonFile(journal, next); state = next; },
    activeWrites: async () => (await engineRequest('/active')).trim() !== '{"busy":false}',
    retain: async pkg => { await atomicFile(artifactPath(pkg), await verifiedRunnerUpdateBytes(pkg, publishers)); },
    install,
    healthy: async installed => {
      const version = await execute('/usr/bin/platfolio-server-runner', ['--version'], { timeout: 10_000 });
      if (version.stdout.trim() !== 'platfolio-server-runner ' + installed.release.version) return false;
      await execute(systemctl, ['is-active', ...services], { timeout: 10_000 });
      const observation = JSON.parse(await engineRequest('/proxy')) as Model['SharedServerFleetProxyObservation'];
      return observation.imageDigest === installed.release.proxyDigest;
    },
    report,
  });
}
