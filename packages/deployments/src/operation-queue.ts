export function operationQueue<Entry>(options: {
  pending: () => Promise<Entry[]>;
  run: (entry: Entry) => Promise<unknown>;
  reportFailure: () => void;
}) {
  let active: Promise<void> | undefined;
  let closed = false;
  function kick() {
    if (active || closed) return;
    active = (async () => {
      for (const entry of await options.pending()) {
        if (closed) return;
        await options.run(entry);
      }
    })().catch(options.reportFailure).finally(() => { active = undefined; });
  }
  const timer = setInterval(kick, 1000);
  timer.unref();
  return { kick, async close() { closed = true; clearInterval(timer); await active; } };
}
