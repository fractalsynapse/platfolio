export interface ExpectedWorkload {
  name: string;
  image?: string | undefined;
  id?: string | undefined;
  digest?: string | undefined;
}

export interface ObservedWorkload {
  name: string;
  image: string | undefined;
  id: string;
  ready: boolean;
  deployedDigest?: string | undefined;
}

/** Providers report the observed name, identity and image before a caller can claim readiness. */
export function verifiedWorkload(expected: ExpectedWorkload, inventory: readonly ObservedWorkload[]) {
  const matches = inventory.filter(({ name }) => name === expected.name);
  const [actual] = matches;
  if (matches.length !== 1 || !actual?.ready ||
      (expected.image !== undefined && actual.image !== expected.image) ||
      (expected.id !== undefined && actual.id !== expected.id) ||
      (expected.digest !== undefined && (actual.deployedDigest ?? actual.image?.split('@').at(-1)) !== expected.digest)) return;
  return actual;
}

export interface PlacementReadback<State, Result> {
  /** Omit to reconcile an operation that already entered the provider. */
  apply?(): Promise<void>;
  read(): Promise<{ projectId: string; workloads: ObservedWorkload[]; state: State }>;
  verify(state: State): Promise<Result | undefined>;
  retry?: { attempts: number; wait(): Promise<unknown> };
}

/** Apply once, then observe until the pinned placement has been verified. */
export async function reconcileWorkloads<State, Result>(
  expected: { projectId?: string | undefined; workloads: readonly ExpectedWorkload[] },
  operation: PlacementReadback<State, Result>,
): Promise<Result | undefined> {
  await operation.apply?.();
  for (let attempt = 0; attempt < (operation.retry?.attempts ?? 1); attempt++) {
    if (attempt) await operation.retry?.wait();
    const observation = await operation.read();
    if (expected.projectId !== undefined && expected.projectId !== observation.projectId) {
      throw new Error('The provider returned a different project');
    }
    if (!expected.workloads.every((workload) => verifiedWorkload(workload, observation.workloads))) continue;
    const result = await operation.verify(observation.state);
    if (result !== undefined) return result;
  }
}
