import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { restoreSpokeRecovery, verifySpokeRecovery } from '../packages/workspaces/src/recovery-bundle.ts';
import { composeRecoveryVolumes } from './spoke-compose-volumes.ts';

type Point = Awaited<ReturnType<typeof verifySpokeRecovery>>;
type Target = Awaited<ReturnType<ReturnType<typeof composeRecoveryVolumes>['inspect']>>;

export function composeSpokeRestore(config: string, project: string, workspace: string, workerDirectory?: string) {
  const engine = composeRecoveryVolumes(config, project, workerDirectory);
  function ownerScope(point: Point) {
    if (point.workspace !== workspace || point.project === project) throw new Error('Choose a new project for the original workspace');
  }
  function reviewDigest(point: Point, target: Target) {
    return 'sha256:' + createHash('sha256').update(JSON.stringify([point, project, target.fingerprint])).digest('hex');
  }
  async function inspectTarget(point: Point) {
    ownerScope(point);
    const target = await engine.inspect('target');
    if (!isDeepStrictEqual(target.images, point.images)) throw new Error('Load the exact archived runtime images before restoring');
    return target;
  }
  return {
    async review(directory: string, ownerKey: Buffer) {
      const point = await verifySpokeRecovery(directory, ownerKey);
      const target = await inspectTarget(point);
      await engine.checkEmpty();
      if ((await engine.inspect('target')).fingerprint !== target.fingerprint) throw new Error('The restore target changed during review');
      return { point, digest: reviewDigest(point, target) };
    },
    async apply(directory: string, ownerKey: Buffer, reviewed?: string) {
      let release: (() => Promise<void>) | undefined;
      try {
        return await restoreSpokeRecovery(directory, ownerKey, async (point) => {
          const target = await inspectTarget(point);
          if (reviewed && reviewDigest(point, target) !== reviewed) throw new Error('The recovery copy or target changed after review');
          release = await engine.reserve('restore');
          await engine.checkEmpty();
          if ((await engine.inspect('target')).fingerprint !== target.fingerprint) throw new Error('The restore target changed before copying');
          return engine.write;
        });
      } finally { await release?.(); }
    },
  };
}
