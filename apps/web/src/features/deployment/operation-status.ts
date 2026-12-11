export interface OperationStatus {
  working: boolean;
  ready: boolean;
  next?: string;
  verified: number;
  checks: number;
  revision: string;
  blocker?: string;
  needsRailway?: boolean;
}

export async function readOperationStatus(url: string, signal = AbortSignal.timeout(10_000)) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' }, cache: 'no-store', redirect: 'manual', signal,
  });
  if (response.type === 'opaqueredirect' || response.status === 404) return;
  if (!response.ok) throw new Error('Platfolio couldn’t read the operation status.');
  return response.json() as Promise<OperationStatus>;
}
