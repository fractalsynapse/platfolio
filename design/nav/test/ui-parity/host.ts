import { createServer } from 'node:http';
import { listen, start } from '../server.ts';
import { dispatch } from '../../../fixtures/operations/product.ts';
import { scenarios, type Scenario } from '../../../fixtures/scenarios/index.ts';
import { context, reset, session } from '../../../fixtures/runtime/session.ts';
import { entryOutcome } from '../../src/server/outcome.ts';

// A lane has one outstanding case and its own loopback transport. Different credentials,
// identities or teams must never share a mutable API server across parallel comparisons.
export const handle = '4'.repeat(43);
export async function lane() {
  let run: ReturnType<typeof session> | undefined;
  const servers = new Map<string, Awaited<ReturnType<typeof start>>>();
  const api = createServer(async (request, response) => {
    const row = run;
    const json = (data: unknown, status = 200) =>
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (!row) return json(null, 503);
    const { origin } = row.state.installation;
    try {
      if (request.url === '/internal/web-session') {
        let body = '';
        for await (const chunk of request) body += chunk;
        const command = JSON.parse(body);
        if (command.handle !== handle) return json(null);
        return json(command.action === 'active' ? { access: 'fixture' } : command.action === 'touch');
      }
      if (request.url === '/api/v1/support/project') {
        const connect = row.state.scenario === 'connect-feedback';
        return json({
          id: 'platfolio',
          title: 'Platfolio',
          role: connect ? 'hub' : 'private',
          allowedOrigins: [connect ? 'https://studio.example' : origin],
          hubOrigin: origin,
          intakeOrigin: origin,
        });
      }
      if (request.url === '/api/v2/setup' && !row.state.owner)
        return json({ title: 'Owner access required' }, 403);
      if (!request.url?.startsWith('/api/v2/') || request.method !== 'GET') return json({}, 404);
      const result = await context.run(row, () => dispatch(row.state, new Request(origin + request.url)));
      response.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text());
    } catch {
      if (!response.headersSent) json({}, 500);
      else response.end();
    }
  });
  const url = await listen(api);
  return {
    async prepare(id: string, scenario: Scenario, path: string) {
      if (run) reset(run.id);
      const role = path.startsWith('/priority-credits/')
        ? 'hub'
        : scenarios[scenario].world.startsWith('spoke')
          ? 'spoke'
          : 'hub';
      const enabled = /^edition-(package|review)-/.test(scenario);
      const key = role + String(enabled);
      if (!servers.has(key))
        servers.set(key, await start('apps/web/dist/server/entry.mjs', url, '/status', role, enabled, true));
      const { origin } = servers.get(key)!;
      run = session(crypto.randomUUID(), id, scenario, origin);
      const notes: string[] = [];
      if (entryOutcome(run.state)) notes.push('Design supplies a post-action notification on direct entry.');
      if (run.state.change?.decision && !run.state.change.plan.expected) notes.push('Design decision record');
      const signedIn =
        path.startsWith('/priority-credits/') ||
        path === '/feedback-connect' ||
        path.endsWith('/deploy') ||
        path.startsWith('/dashboard') ||
        path.startsWith('/embed/');
      return { origin, signedIn, role, notes, run };
    },
    stop() {
      if (run) reset(run.id);
      for (const server of servers.values()) server.stop();
      api.closeAllConnections();
      api.close();
    },
  };
}
