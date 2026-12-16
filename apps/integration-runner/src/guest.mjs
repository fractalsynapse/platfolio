import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const commands = createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
const fail = () => send({ kind: 'failed' });
let bindings;
let ready = false;
let active = false;
let pending;

async function start({ bundle, capabilities, process: target }) {
  await writeFile('/tmp/integration.mjs', Buffer.from(bundle, 'base64'), { flag: 'wx', mode: 0o600 });
  const { default: factory } = await import('file:///tmp/integration.mjs');
  bindings = await factory();
  for (const capability of capabilities) {
    const binding = bindings?.[capability];
    if (!binding || typeof binding !== 'object' ||
      !Object.values(binding).some(method => typeof method === 'function')) throw new Error('Missing binding');
  }
  await bindings.ready?.({ role: 'spoke', process: target });
  ready = true;
  send({ kind: 'result', value: capabilities });
}

function broker(operation, input) {
  if (!active || pending || typeof operation !== 'string') return Promise.reject(new Error('Provider request unavailable'));
  return new Promise((resolve, reject) => {
    const brokerId = randomUUID();
    pending = { brokerId, resolve, reject };
    send({ kind: 'broker', brokerId, operation, input });
  });
}

async function invoke({ capability, method, input }) {
  if (!ready || active || !Object.hasOwn(bindings, capability) || !Object.hasOwn(bindings[capability], method)) {
    fail();
    return;
  }
  const binding = bindings[capability];
  if (typeof binding[method] !== 'function') { fail(); return; }
  active = true;
  try {
    const value = await binding[method](input, Object.freeze({ broker }));
    send({ kind: 'result', value: value ?? null });
  } catch {
    fail();
  } finally {
    active = false;
    pending?.reject(new Error('Integration invocation ended'));
    pending = undefined;
  }
}

for await (const line of commands) {
  try {
    const { kind, payload } = JSON.parse(line);
    if (kind === 'start' && !ready) await start(payload);
    else if (kind === 'invoke') void invoke(payload);
    else if (kind === 'resume' && pending?.brokerId === payload.brokerId) {
      const record = pending;
      pending = undefined;
      if (payload.outcome.kind === 'result') record.resolve(payload.outcome.value);
      else record.reject(new Error('The spoke refused the provider request'));
    } else fail();
  } catch {
    fail();
  }
}
