import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retireRailwayServiceVariable } from '../src/railway-service.ts';
import type { RailwayTransport } from '../src/railway-transport.ts';

test('retiring the site database reference uses scoped names and makes no write on retry', async () => {
  const placement = { projectId: 'hub', environmentId: 'staging', serviceId: 'site' };
  const database = 'PLATFOLIO_DB_URL';
  const unrelated = 'PLATFOLIO_WEB_SESSION_KEY';
  const names = new Set([database, unrelated]);
  const writes: string[] = [];
  const transport = {
    async graphql({ operation, variables }) {
      if (operation === 'environment.config') {
        assert.deepEqual(variables, { projectId: 'hub', environmentId: 'staging' });
        return { environment: { config: { services: {
          site: { variables: Object.fromEntries([...names].map((name) => [name, { value: null }])) },
          api: { variables: { [database]: { value: null } } },
        } } } };
      }
      assert.equal(operation, 'variableDelete');
      assert.deepEqual(variables, { input: { ...placement, name: database } });
      assert.equal(writes.at(-1), 'authorized');
      names.delete(database);
      writes.push('removed');
      return { variableDelete: true };
    },
  } as RailwayTransport;
  const access = { transport, credential: { kind: 'workspace' as const, token: 'fixture-grant' } };
  const beforeWrite = async () => { writes.push('authorized'); };
  await retireRailwayServiceVariable(access, placement, database, beforeWrite);
  await retireRailwayServiceVariable(access, placement, database, beforeWrite);
  assert.deepEqual(writes, ['authorized', 'removed']);
  assert.deepEqual([...names], [unrelated]);
});
