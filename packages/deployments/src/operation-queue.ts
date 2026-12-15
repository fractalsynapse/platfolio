export function operationQueue<Entry>(options: {
  pending: () => Promise<Entry[]>;
  run: (entry: Entry) => Promise<unknown>;
  reportFailure: () => void;
  intervalMs?: number;
}) {
  let active: Promise<void> | undefined;
  let closed = false;
  function kick() {
    if (active || closed) return;
    active = (async () => {
      for (const entry of await options.pending()) {
        if (closed) return;
        try {
          await options.run(entry);
        } catch {
          // Leave recovery to this entry's reconciler and continue with independent work.
          options.reportFailure();
        }
      }
    })().catch(options.reportFailure).finally(() => { active = undefined; });
  }
  const timer = setInterval(kick, options.intervalMs ?? 1000);
  timer.unref();
  return { kick, async close() { closed = true; clearInterval(timer); await active; } };
}
