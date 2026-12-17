import { availableParallelism, cpus, freemem, totalmem } from 'node:os';
import { statfs } from 'node:fs/promises';
import type { RunnerSchemas as Model } from '@platfolio/workspaces/server-runner-wire';

type Capacity = Model['ServerRunnerObservedCapacity'];

export function runnerCapacity(directory: string, gpu?: () => Promise<NonNullable<Capacity['gpus']>>, clock = Date.now) {
  function cpuSample() {
    return cpus().reduce(({ total, idle }, cpu) => ({
      total: total + Object.values(cpu.times).reduce((sum, value) => sum + value, 0),
      idle: idle + cpu.times.idle,
    }), { total: 0, idle: 0 });
  }
  let sample = { ...cpuSample(), at: clock() };
  return async (): Promise<Capacity | undefined> => {
    const at = clock();
    const window = Math.floor((at - sample.at) / 1000);
    if (window < 1) return;
    const measured = cpuSample();
    const old = sample;
    sample = { ...measured, at };
    if (window > 300 || measured.total <= old.total || measured.idle < old.idle) return;
    const cpuCores = availableParallelism();
    const used = 1 - (measured.idle - old.idle) / (measured.total - old.total);
    const disk = await statfs(directory);
    const memoryBytes = totalmem();
    const gpus = await gpu?.().catch(() => undefined);
    return { observedAt: new Date(at).toISOString(), sampleWindowSeconds: window, cpuCores,
      cpuUsedMillis: Math.round(Math.min(1, Math.max(0, used)) * cpuCores * 1000),
      memoryBytes, memoryUsedBytes: Math.max(0, memoryBytes - freemem()),
      storageBytes: disk.blocks * disk.bsize, storageUsedBytes: (disk.blocks - disk.bfree) * disk.bsize,
      availableStorageBytes: disk.bavail * disk.bsize, ...(gpus !== undefined ? { gpus } : {}) };
  };
}

export async function nvidiaRunnerGpus() {
  const { execute } = await import('./preflight.ts');
  const output = await execute('/usr/bin/nvidia-smi', [
    '--query-gpu=uuid,name,memory.total,memory.used,utilization.gpu', '--format=csv,noheader,nounits',
  ], { timeout: 3000, maxBuffer: 65536 });
  return output.stdout.trim().split('\n').filter(Boolean).map(line => {
    const [rawId, rawModel, rawMemory, rawUsed, rawUtilization] = line.split(',').map(part => part.trim());
    const memory = Number(rawMemory);
    const used = Number(rawUsed);
    const utilization = Number(rawUtilization);
    if (!rawId || !/^GPU-[0-9a-f-]{36}$/i.test(rawId) || !rawModel || !Number.isSafeInteger(memory) || memory <= 0) {
      throw new Error('Invalid NVIDIA inventory sample');
    }
    return { deviceId: rawId, model: rawModel.slice(0, 120), memoryBytes: memory * 1024 ** 2,
      ...(Number.isSafeInteger(used) && used >= 0 && used <= memory ? { memoryUsedBytes: used * 1024 ** 2 } : {}),
      ...(Number.isInteger(utilization) && utilization >= 0 && utilization <= 100 ? { utilizationPermille: utilization * 10 } : {}),
      allocatable: true };
  });
}
