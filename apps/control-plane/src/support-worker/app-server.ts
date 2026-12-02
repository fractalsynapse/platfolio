import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter, once } from 'node:events';
import { z } from 'zod';
import { SupportWorkerLoginSchema } from '@platfolio/contracts';

type Message = { id?: number; method?: string; result?: unknown; error?: unknown; params?: unknown };
const account = z.object({ account: z.unknown().nullable() });
const login = SupportWorkerLoginSchema.extend({ loginId: z.string(), type: z.literal('chatgptDeviceCode') });
const threadResponse = z.object({ thread: z.object({ id: z.string() }) });
const turnResponse = z.object({ turn: z.object({ id: z.string(), status: z.string() }) });
const turnNotification = turnResponse.extend({ threadId: z.string() });
const mcpCredentialVariable = 'PLATFOLIO_AGENT_MCP_TOKEN';

/** The worker owns scheduling. This client drives the App Server protocol directly. */
export class CodexAppServer {
  readonly #events = new EventEmitter();
  readonly #pending = new Map<number, (message?: Message) => void>();
  #id = 0;
  #closed = false;
  #child;

  constructor(options: { executable: string; home: string; cwd: string; mcpUrl: string; mcpCredential: string }) {
    this.#child = spawn(options.executable, ['app-server', '--listen', 'stdio://',
      '-c', 'features.shell_tool=false', '-c', 'features.view_image=false',
      '-c', 'features.apps=false', '-c', 'features.image_generation=false',
      '-c', 'features.multi_agent=false', '-c', 'features.multi_agent_v2=false',
      '-c', 'features.skill_search=false', '-c', 'features.skill_mcp_dependency_install=false',
      '-c', 'features.skip_host_skill_discovery=true',
      '-c', 'web_search="disabled"', '-c', 'forced_login_method="chatgpt"',
      '-c', 'history.persistence="none"', '-c', 'cli_auth_credentials_store="file"',
      '-c', 'mcp_servers.platfolio.url=' + JSON.stringify(options.mcpUrl),
      '-c', 'mcp_servers.platfolio.bearer_token_env_var=' + JSON.stringify(mcpCredentialVariable),
      '-c', 'mcp_servers.platfolio.required=true',
    ], {
      cwd: options.cwd, stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin', HOME: options.cwd,
        CODEX_HOME: options.home, [mcpCredentialVariable]: options.mcpCredential },
    });
    const closed = () => {
      this.#closed = true;
      for (const finish of this.#pending.values()) finish();
      this.#events.emit('closed');
    };
    this.#child.on('error', closed);
    this.#child.on('exit', closed);
    this.#child.stdin.on('error', closed);
    createInterface({ input: this.#child.stdout }).on('line', line => {
      let message: Message;
      try { message = JSON.parse(line) as Message; }
      catch { return; }
      if (message.method && message.id !== undefined) {
        // The background worker has no interactive approval or arbitrary execution channel.
        this.#send({ id: message.id, error: { code: -32601, message: 'Unsupported request from App Server' } });
      } else if (message.id !== undefined) {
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
    await this.request('initialize', { clientInfo: { name: 'platfolio-support-worker', title: 'Platfolio Support', version: '1.0.0' } });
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

  async turn(instructions: string, prompt: string) {
    const { thread } = threadResponse.parse(await this.request('thread/start', {
      ephemeral: true, developerInstructions: instructions, approvalPolicy: 'never', sandbox: 'read-only',
    }));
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
      const result = await completed;
      if (result.id !== turn.id || result.status !== 'completed') throw new Error('Codex turn did not complete');
    } catch (error) {
      if (turnId) await this.request('turn/interrupt', { threadId: thread.id, turnId }, 1000).catch(() => undefined);
      this.close();
      throw error;
    } finally {
      clearTimeout(timeout);
      controller.abort();
      this.#events.off('closed', abort);
    }
  }

  close() {
    this.#child.kill();
  }
}
