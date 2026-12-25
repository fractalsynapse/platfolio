import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter, once } from 'node:events';
import { z } from 'zod';
import { SupportWorkerLoginSchema, type AgentTool } from '@platfolio/contracts';

export type CodexRunProgress =
  { phase: 'started'; turnId: string } |
  { phase: 'tool_requested' | 'tool_completed'; tool: string } |
  { phase: 'completed'; turnId: string } |
  { phase: 'failed' };

type Message = { id?: number | string; method?: string; result?: unknown; error?: unknown; params?: unknown };
const account = z.object({ account: z.unknown().nullable() });
const login = SupportWorkerLoginSchema.extend({ loginId: z.string(), type: z.literal('chatgptDeviceCode') });
const threadResponse = z.object({ thread: z.object({ id: z.string() }) });
const turnResponse = z.object({ turn: z.object({ id: z.string(), status: z.string() }) });
const turnNotification = turnResponse.extend({ threadId: z.string() });
const toolCall = z.object({
  threadId: z.string(), turnId: z.string(), callId: z.string(), tool: z.string(),
  namespace: z.null().optional(), arguments: z.json(),
});
const toolOutput = (success: boolean, text: string) => ({ success, contentItems: [{ type: 'inputText', text }] });
type ActiveTools = { threadId: string; turnId?: string; tools: ReadonlyMap<string, AgentTool>; calls: Set<string>;
  progress?: (event: CodexRunProgress) => void };
function progress(active: ActiveTools, event: CodexRunProgress) {
  try { active.progress?.(event); } catch { /* Observers cannot change the worker turn. */ }
}

/** The worker owns scheduling. This client drives the App Server protocol directly. */
export class CodexAppServer {
  readonly #events = new EventEmitter();
  readonly #pending = new Map<number, (message?: Message) => void>();
  #id = 0;
  #closed = false;
  #child;
  readonly #childClosed: Promise<void>;
  #activeTools: ActiveTools | undefined;

  constructor(options: { executable: string; home: string; cwd: string }) {
    this.#child = spawn(options.executable, ['app-server', '--listen', 'stdio://',
      '-c', 'features.shell_tool=false', '-c', 'features.view_image=false',
      '-c', 'features.apps=false', '-c', 'features.image_generation=false',
      '-c', 'features.multi_agent=false', '-c', 'features.multi_agent_v2=false',
      '-c', 'features.skill_search=false', '-c', 'features.skill_mcp_dependency_install=false',
      '-c', 'features.skip_host_skill_discovery=true',
      '-c', 'web_search="disabled"', '-c', 'forced_login_method="chatgpt"',
      '-c', 'history.persistence="none"', '-c', 'cli_auth_credentials_store="file"',
    ], {
      cwd: options.cwd, stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin', HOME: options.cwd,
        CODEX_HOME: options.home },
    });
    const closed = () => {
      this.#closed = true;
      for (const finish of this.#pending.values()) finish();
      this.#events.emit('closed');
    };
    this.#child.on('error', closed);
    this.#child.on('exit', closed);
    this.#child.stdin.on('error', closed);
    this.#childClosed = new Promise(resolve => this.#child.once('close', () => resolve()));
    createInterface({ input: this.#child.stdout }).on('line', line => {
      let message: Message;
      try { message = JSON.parse(line) as Message; }
      catch { return; }
      if (message.method && message.id !== undefined) {
        if (message.method === 'item/tool/call') {
          void this.#callTool(message.id, message.params);
        } else {
          this.#send({ id: message.id, error: { code: -32601, message: 'Unsupported request from App Server' } });
        }
      } else if (typeof message.id === 'number') {
        this.#pending.get(message.id)?.(message);
      } else if (message.method) {
        // App Server sends an `error` notification for recoverable retries too.
        this.#events.emit('notification:' + message.method, message.params);
      }
    });
  }

  get closed() { return this.#closed; }

  #send(message: object) {
    if (!this.#closed) this.#child.stdin.write(JSON.stringify(message) + '\n');
  }

  async #callTool(id: number | string, params: unknown) {
    const call = toolCall.safeParse(params);
    const active = this.#activeTools;
    if (call.success && active?.threadId === call.data.threadId &&
        (!active.turnId || active.turnId === call.data.turnId) && !active.calls.has(call.data.callId)) {
      const tool = active.tools.get(call.data.tool);
      if (tool) {
        active.calls.add(call.data.callId);
        progress(active, { phase: 'tool_requested', tool: call.data.tool });
        try {
          const result = await tool.call(call.data.arguments);
          this.#send({ id, result: toolOutput(true, JSON.stringify(result ?? null)) });
          progress(active, { phase: 'tool_completed', tool: call.data.tool });
          return;
        } catch {
          // Tool errors may contain report text or credentials. Return a generic refusal.
        }
      }
    }
    this.#send({ id, result: toolOutput(false, 'The spoke refused this tool call.') });
  }

  async request(method: string, params: object, timeout = 10_000) {
    if (this.#closed) throw new Error('Codex App Server is unavailable');
    const id = ++this.#id;
    return await new Promise<unknown>((resolve, reject) => {
      const finish = (message?: Message) => {
        clearTimeout(timer);
        this.#pending.delete(id);
        if (!message || message.error) reject(new Error('Codex App Server could not complete ' + method));
        else resolve(message.result);
      };
      const timer = setTimeout(finish, timeout);
      this.#pending.set(id, finish);
      this.#send({ id, method, params });
    });
  }

  async initialize() {
    await this.request('initialize', { capabilities: { experimentalApi: true }, clientInfo: { name: 'platfolio-support-worker', title: 'Platfolio Support', version: '1.0.0' } });
    this.#send({ method: 'initialized' });
  }

  async connected() {
    return Boolean(account.parse(await this.request('account/read', { refreshToken: false })).account);
  }

  async connect() {
    if (await this.connected()) throw new Error('Codex is already connected');
    const result = login.parse(await this.request('account/login/start', { type: 'chatgptDeviceCode' }));
    return { verificationUrl: result.verificationUrl, userCode: result.userCode };
  }

  async disconnect() {
    await this.request('account/logout', {});
  }

  async startThread(instructions: string, tools: readonly AgentTool[]) {
    return threadResponse.parse(await this.request('thread/start', {
      ephemeral: true, developerInstructions: instructions, approvalPolicy: 'never', sandbox: 'read-only',
      dynamicTools: tools.map(({ name, description, inputSchema }) => ({
        type: 'function', name, description, inputSchema,
      })),
    })).thread;
  }

  async turn(instructions: string, prompt: string, tools: readonly AgentTool[], observe?: (event: CodexRunProgress) => void) {
    const thread = await this.startThread(instructions, tools);
    const active: ActiveTools = { threadId: thread.id, tools: new Map(tools.map(tool => [tool.name, tool])), calls: new Set(),
      ...(observe ? { progress: observe } : {}) };
    this.#activeTools = active;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 180_000);
    const completed = (async () => {
      while (!controller.signal.aborted) {
        const [event] = await once(this.#events, 'notification:turn/completed', { signal: controller.signal });
        const result = turnNotification.safeParse(event);
        if (result.success && result.data.threadId === thread.id) return result.data.turn;
      }
      throw new Error('Codex turn did not complete');
    })();
    void completed.catch(() => undefined);
    const abort = () => controller.abort();
    this.#events.once('closed', abort);
    let turnId: string | undefined;
    try {
      const { turn } = turnResponse.parse(await this.request('turn/start', { threadId: thread.id,
        input: [{ type: 'text', text: prompt, text_elements: [] }], approvalPolicy: 'never',
        sandboxPolicy: { type: 'readOnly', networkAccess: false },
      }));
      turnId = turn.id;
      active.turnId = turn.id;
      progress(active, { phase: 'started', turnId: turn.id });
      const result = await completed;
      if (result.id !== turn.id || result.status !== 'completed') throw new Error('Codex turn did not complete');
      progress(active, { phase: 'completed', turnId: turn.id });
    } catch (error) {
      progress(active, { phase: 'failed' });
      if (turnId) await this.request('turn/interrupt', { threadId: thread.id, turnId }, 1000).catch(() => undefined);
      await this.close();
      throw error;
    } finally {
      this.#activeTools = undefined;
      clearTimeout(timeout);
      controller.abort();
      this.#events.off('closed', abort);
    }
  }

  close() {
    if (!this.#child.killed) this.#child.kill();
    return this.#childClosed;
  }
}
