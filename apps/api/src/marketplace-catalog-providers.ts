import { createHash, timingSafeEqual } from 'node:crypto';
import { Client } from 'pg';
import { z } from 'zod';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { KernelContext } from '@platfolio/kernel';
import { integrationScopeKey, type IntegrationScope } from '../../../packages/contracts/src/integration-state.ts';
import type { MarketplaceCatalogContext, MarketplaceCatalogProvider } from '../../../packages/contracts/src/marketplace-catalog-provider.ts';
import { marketplaceCatalogCapability, marketplaceCatalogId, type RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { stagingCatalogNamespace } from '../../../packages/integration-marketplace/src/staging-catalog-candidate.ts';
import { identifyOperator } from './operator.ts';
import { productProblem } from './product-problem.ts';

const scope = { kind: 'workspace' } as const;
const packageScope = '@platfolio/';
const settingsSchema = z.record(marketplaceCatalogId, z.record(z.string(), z.string()));

const limitCatalogBody = bodyLimit({ maxSize: 8_388_608, onError: () => productProblem(400) });

export const catalogRequestBody: MiddlewareHandler = (context, next) => {
  const incoming = context.req.raw;
  const { headers, body } = incoming;
  if (body && (!headers.has('content-length') || headers.has('transfer-encoding'))) {
    // The Node adapter exposes a lazy Request wrapper. Hono's limiter rebuilds
    // requests with no declared length and needs a native Request in that path.
    context.req.raw = new Request(incoming.url, {
      method: incoming.method, headers, body, signal: incoming.signal, duplex: 'half',
    });
  }
  return limitCatalogBody(context, next);
};


export function configureMarketplaceCatalogs(raw: string | undefined, installationId: string, connectionString?: string, stagingRaw?: string) {
  const configured = settingsSchema.parse(raw ? JSON.parse(raw) as unknown : {});
  const staged = settingsSchema.parse(stagingRaw ? JSON.parse(stagingRaw) as unknown : {});
  const hostDatabase = 'platfolio:database';
  function resolve(manifest: RuntimeIntegrationManifest, target: IntegrationScope = scope) {
    const namespace = manifest.name.slice(packageScope.length);
    const settingsByPackage = target.kind === 'team' ? staged : configured;
    const selected = Object.hasOwn(settingsByPackage, namespace) ? settingsByPackage[namespace]! : {};
    const settings: Record<string, string> = {};
    let schema: string | undefined;
    for (const [key, type] of Object.entries(manifest.platfolioIntegration.settings)) {
      const value = Object.hasOwn(selected, key) && selected[key];
      if (!value) return;
      if (value === hostDatabase) {
        if (type !== 'credentialRef' || !connectionString) return;
        schema = 'catalog_' + createHash('sha256').update(JSON.stringify([installationId, namespace, integrationScopeKey(target)]))
          .digest('hex').slice(0, 40);
        const scoped = new URL(connectionString);
        if (!['postgres:', 'postgresql:'].includes(scoped.protocol)) return;
        const options = scoped.searchParams.get('options');
        scoped.searchParams.set('options', (options ? options + ' ' : '') + '-csearch_path=' + schema);
        settings[key] = scoped.href;
      } else {
        settings[key] = value;
      }
    }
    const context: MarketplaceCatalogContext = { installationId, settings: Object.freeze(settings) };
    return { context, schema };
  }
  return {
    settings: (manifest: RuntimeIntegrationManifest, target?: IntegrationScope) => resolve(manifest, target)?.context,
    async prepare(manifest: RuntimeIntegrationManifest, target: IntegrationScope) {
      const schema = resolve(manifest, target)?.schema;
      if (!schema) return;
      const client = new Client({ connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 10_000 });
      try {
        await client.connect();
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', ['platfolio.catalog', schema]);
        await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
        await client.query('COMMIT');
      } finally {
        await client.end();
      }
    },
  };
}

export function marketplaceCatalogProviders(context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>,
  staging?: { teamId: string; catalogs: readonly string[]; accessKey: string | undefined }) {
  const state = context.store.runtimeIntegrations;
  const rehearsal = staging && { kind: 'team' as const, teamId: staging.teamId };
  const hashKey = (value: string) => createHash('sha256').update(value).digest();
  const rehearsalKey = staging?.accessKey && hashKey(staging.accessKey);

  async function use<T>(id: string, invoke: (binding: MarketplaceCatalogProvider, catalog: { kind: string; title: string }) => Promise<T>,
    target: IntegrationScope = scope) {
    if (!marketplaceCatalogId.safeParse(id).success) return;
    return runtime.use(target, packageScope + id, 'api', marketplaceCatalogCapability, async (binding, pin) => {
      const release = await state.release(pin.releaseId);
      const catalog = release?.evidence.manifest.platfolioIntegration.marketplaceCatalog;
      if (catalog && (target.kind === 'workspace' ? !release?.candidate : stagingCatalogNamespace(release?.candidate?.receiptId) === id)) {
        return invoke(binding as MarketplaceCatalogProvider, catalog);
      }
    });
  }

  async function installed() {
    return (await state.list(scope)).filter(row => row.state === 'enabled' && row.installationRole === 'hub' &&
      row.package.startsWith(packageScope)).map(row => row.package.slice(packageScope.length));
  }

  async function authorize(request: Request, teamId: string) {
    const identity = await identifyOperator(context, request);
    if (identity.status !== 200) return identity.status === 401 ? 401 as const : 403 as const;
    if (identity.operator.claims.clientId !== 'platfolio-web') return 403 as const;
    const membership = await context.store.getTeamMember(teamId, identity.operator.person.id);
    return !membership.ok ? 404 as const : membership.value.role === 'owner' ? 200 as const : 403 as const;
  }

  async function tick() {
    for (const id of await installed()) {
      await use(id, async provider => provider.reconcile?.()).catch(() => {
        context.logger.warn('Could not reconcile a marketplace catalog provider.');
      });
    }
    if (rehearsal) for (const id of staging?.catalogs ?? []) {
      await use(id, async provider => provider.reconcile?.(), rehearsal).catch(() => {
        context.logger.warn('Could not reconcile a staging marketplace catalog provider.');
      });
    }
  }

  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    running ??= tick().catch(() => context.logger.warn('Could not inspect active marketplace catalogs.'))
      .finally(() => { running = undefined; });
  }, 1_000);
  timer.unref();

  return {
    async list() {
      const catalogs = [{ id: 'platforms', kind: 'platforms', title: 'Platforms' },
        { id: 'integrations', kind: 'integrations', title: 'Integrations' }];
      for (const id of await installed()) {
        const entry = await use(id, async (_provider, catalog) => ({ id, ...catalog })).catch(() => undefined);
        if (entry) catalogs.push(entry);
      }
      return { items: catalogs };
    },
    async handle(id: string, request: Request, path: string) {
      try {
        return await use(id, provider => provider.handle({ request, path,
          authorizeTeamOwner: teamId => authorize(request, teamId) })) ?? productProblem(404);
      } catch {
        return productProblem(503);
      }
    },
    async handleStaging(id: string, request: Request, path: string) {
      if (!rehearsal || !staging?.catalogs.includes(id)) return productProblem(404);
      const provided = request.headers.get('X-Platfolio-Staging-Catalog-Key');
      const member = await identifyOperator(context, request).then(identity =>
        identity.status === 200 && context.store.getTeamMember(rehearsal.teamId, identity.operator.person.id).then(value => value.ok));
      if (!member && !(provided && rehearsalKey && timingSafeEqual(rehearsalKey, hashKey(provided)))) {
        return productProblem(404);
      }
      const headers = new Headers(request.headers);
      headers.delete('X-Platfolio-Staging-Catalog-Key');
      try {
        const forwarded = new Request(request.url, { method: request.method, headers, body: request.body, duplex: 'half' });
        return await use(id, provider => provider.handle({ request: forwarded, path,
          authorizeTeamOwner: teamId => teamId === rehearsal.teamId ? authorize(request, teamId) : Promise.resolve(404) }), rehearsal) ??
          productProblem(404);
      } catch {
        return productProblem(503);
      }
    },
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}
