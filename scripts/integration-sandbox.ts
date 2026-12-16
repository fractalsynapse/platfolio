import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { promisify } from 'node:util';
import { sandboxHealth, sandboxInvoke, sandboxOutcome, sandboxResume, sandboxStart } from '../packages/contracts/src/integration-rpc.ts';

const execute = promisify(execFile);
const containerTool = '/usr/bin/docker';
const image = process.env.PLATFOLIO_SANDBOX_GUEST_IMAGE;
const token = process.env.PLATFOLIO_SANDBOX_RUNNER_TOKEN;
const port = Number(process.env.PLATFOLIO_SANDBOX_LISTEN_PORT ?? 9060);
if (!image || !/^[a-z0-9][a-z0-9.:/_-]*@sha256:[a-f0-9]{64}$/.test(image) ||
    !token || !/^[A-Za-z0-9_-]{40,256}$/.test(token) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Configure a pinned sandbox guest image, an installation runner token, and a loopback port');
}
const expected = Buffer.from('Bearer ' + token);
const maxFrame = 256 * 1024;
const maxBody = 12 * 1024 * 1024;
const sessions = new Map<string, ReturnType<typeof guest>>();

type Outcome = ReturnType<typeof sandboxOutcome.parse>;

function checkAccess(request: IncomingMessage) {
  const authorization = Buffer.from(request.headers.authorization ?? '');
  return authorization.length === expected.length && timingSafeEqual(authorization, expected);
}
function reply(response: ServerResponse, status: number, body: unknown = null) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}
async function readBody(request: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > limit) throw new Error('Sandbox request exceeds limit');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function healthy() {
  const { stdout } = await execute(containerTool, ['info', '--format', '{{if index .Runtimes "runsc"}}runsc{{end}}'], { timeout: 2_000, maxBuffer: 4096 });
  if (stdout.trim() !== 'runsc') return false;
  await execute(containerTool, ['image', 'inspect', '--format', '{{.Id}}', image!], { timeout: 2_000, maxBuffer: 4096 });
  return true;
}

function guest(id: string) {
  const container = 'platfolio-integration-' + id;
  const child = spawn(containerTool, [
    'run', '--rm', '--interactive', '--name', container, '--runtime=runsc', '--network=none',
    '--read-only', '--user=65532:65532', '--cap-drop=ALL', '--security-opt=no-new-privileges',
    '--pids-limit=32', '--memory=160m', '--memory-swap=160m', '--cpus=0.5', '--pull=never',
    '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=12m,mode=1777', '--log-driver=none', image!,
  ], { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: '/usr/bin:/bin' } });
  let frame = Buffer.alloc(0);
  let exchange: { resolve: (value: Outcome) => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> } | undefined;
  let broker: string | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  function scheduleExpiry() {
    if (idle) clearTimeout(idle);
    idle = setTimeout(close, 90_000).unref();
  }
  function close() {
    if (expired) return;
    expired = true;
    sessions.delete(id);
    if (idle) clearTimeout(idle);
    if (exchange) {
      clearTimeout(exchange.timeout);
      exchange.reject(new Error('The integration sandbox stopped'));
      exchange = undefined;
    }
    child.stdin.destroy();
    void execute(containerTool, ['rm', '-f', container], { timeout: 4_000 }).catch(() => undefined);
    child.kill();
  }
  child.once('error', close);
  child.once('exit', close);
  child.stdin.on('error', close);
  child.stdout.on('error', close);
  child.stdout.on('data', (chunk: Buffer) => {
    // A malicious guest controls stdout. Cap bytes before collecting any complete frame.
    if (frame.length + chunk.length > maxFrame) { close(); return; }
    frame = Buffer.concat([frame, chunk]);
    const newline = frame.indexOf(10);
    if (newline < 0) return;
    if (newline !== frame.length - 1 || !exchange) { close(); return; }
    try {
      const outcome = sandboxOutcome.parse(JSON.parse(frame.subarray(0, newline).toString('utf8')));
      clearTimeout(exchange.timeout);
      exchange.resolve(outcome);
      exchange = undefined;
      broker = outcome.kind === 'broker' ? outcome.brokerId : undefined;
      frame = Buffer.alloc(0);
      scheduleExpiry();
    } catch {
      close();
    }
  });
  scheduleExpiry();
  return {
    close,
    send(kind: 'start' | 'invoke' | 'resume', payload: unknown) {
      if (expired || exchange) throw new Error('The integration sandbox is unavailable');
      if (kind === 'resume') {
        const resume = sandboxResume.parse(payload);
        if (resume.brokerId !== broker) throw new Error('Provider continuation mismatch');
      } else if (broker) throw new Error('The sandbox has a pending provider request');
      broker = undefined;
      return new Promise<Outcome>((resolve, reject) => {
        exchange = { resolve, reject, timeout: setTimeout(close, 15_000).unref() };
        child.stdin.write(JSON.stringify({ kind, payload }) + '\n');
      });
    },
  };
}

async function route(request: IncomingMessage, response: ServerResponse) {
  if (!checkAccess(request)) return reply(response, 401);
  if (request.method === 'GET' && request.url === '/v1/health') {
    return await healthy().catch(() => false) ? reply(response, 200, sandboxHealth.parse({ ready: true, isolation: 'gvisor', protocol: 1 })) : reply(response, 503);
  }
  if (request.method === 'POST' && request.url === '/v1/sessions') {
    if (sessions.size >= 16) return reply(response, 429);
    const input = sandboxStart.parse(await readBody(request, maxBody));
    if ('sha256:' + createHash('sha256').update(Buffer.from(input.bundle, 'base64')).digest('hex') !== input.digest) return reply(response, 422);
    if (!await healthy().catch(() => false) || sessions.size >= 16) return reply(response, 503);
    const id = randomUUID();
    const sandbox = guest(id);
    sessions.set(id, sandbox);
    try {
      const outcome = await sandbox.send('start', input);
      if (outcome.kind !== 'result' || JSON.stringify(outcome.value) !== JSON.stringify(input.capabilities)) throw new Error('Required bindings are unavailable');
      return reply(response, 201, { sessionId: id, capabilities: input.capabilities });
    } catch {
      sandbox.close();
      return reply(response, 503);
    }
  }
  const match = request.url?.match(/^\/v1\/sessions\/([a-f0-9-]{36})(?:\/(invoke|resume))?$/);
  const session = match && sessions.get(match[1]!);
  if (!session) return reply(response, 404);
  if (request.method === 'DELETE' && !match[2]) { session.close(); return reply(response, 200); }
  if (request.method === 'POST' && match[2]) {
    const command = match[2] === 'invoke' ? 'invoke' : 'resume';
    const payload = await readBody(request, maxFrame);
    const result = await session.send(command, (command === 'invoke' ? sandboxInvoke : sandboxResume).parse(payload));
    return reply(response, 200, result);
  }
  return reply(response, 404);
}

const server = createServer({ requestTimeout: 20_000, headersTimeout: 5_000 }, (request, response) => {
  void route(request, response).catch(() => {
    if (!response.headersSent) reply(response, 422);
    else response.destroy();
  });
});
server.listen(port, '127.0.0.1');
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => {
  server.close();
  for (const session of sessions.values()) session.close();
});
