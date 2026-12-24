import { z } from 'zod';
import type { KernelContext } from '@platfolio/kernel';
import type { MarketplaceCatalogContext, MarketplaceCatalogProvider } from '../../../packages/contracts/src/marketplace-catalog-provider.ts';
import { marketplaceCatalogCapability, marketplaceCatalogId, type RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { identifyOperator } from './operator.ts';
import { productProblem } from './product-problem.ts';

const scope = { kind: 'workspace' } as const;
const packageScope = '@platfolio/';
const settingsSchema = z.record(marketplaceCatalogId, z.record(z.string(), z.string()));

export function configureMarketplaceCatalogs(raw: string | undefined, installationId: string) {
  const configured = settingsSchema.parse(raw ? JSON.parse(raw) as unknown : {});
  return (manifest: RuntimeIntegrationManifest): MarketplaceCatalogContext | undefined => {
    const namespace = manifest.name.slice(packageScope.length);
    const settings = Object.hasOwn(configured, namespace) ? configured[namespace]! : {};
    const declared = Object.keys(manifest.platfolioIntegration.settings);
    if (declared.some(key => !Object.hasOwn(settings, key) || settings[key] === '')) return;
    return { installationId, settings: Object.freeze(Object.fromEntries(declared.map(key => [key, settings[key]!])) ) };
  };
}

export function marketplaceCatalogProviders(context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>) {
  const state = context.store.runtimeIntegrations;

  async function use<T>(id: string, invoke: (binding: MarketplaceCatalogProvider, catalog: { kind: string; title: string }) => Promise<T>) {
    if (!marketplaceCatalogId.safeParse(id).success) return;
    return runtime.use(scope, packageScope + id, 'api', marketplaceCatalogCapability, async (binding, pin) => {
      const catalog = (await state.release(pin.releaseId))?.evidence.manifest.platfolioIntegration.marketplaceCatalog;
      if (catalog) return invoke(binding as MarketplaceCatalogProvider, catalog);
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
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}
