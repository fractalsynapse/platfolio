import { createHash, timingSafeEqual } from 'node:crypto';
import { createKernel, disposeKernel, type KernelOptions } from './app.ts';

export function matchesWorkerCredential(header: string | undefined, secret: string) {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(header ?? ''), hash('Bearer ' + secret));
}

/** Run a worker with its own Cordis context and shut down its registered effects on a signal. */
export function runWorker(name: string, configure: () => KernelOptions | Promise<KernelOptions>) {
  const boot = Promise.resolve().then(configure).then(createKernel);
  let closing: Promise<void> | undefined;
  const stop = () => {
    closing ??= boot.then(disposeKernel).catch(() => {
      process.stderr.write(name + ': shutdown failed\n');
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  void boot.then((ctx) => {
    if (!closing) process.stdout.write(name + ' listening on ' + String(ctx.server.address.port) + '\n');
  }).catch(() => {
    process.stderr.write(name + ': could not start. Check the worker configuration and services.\n');
    process.exitCode = 1;
  });
}
