import { existsSync, readdirSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import starlight from '@astrojs/starlight';
import react from '@astrojs/react';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { adapters } from './routes.mjs';

const path = name => fileURLToPath(new URL(name, import.meta.url));
const web = path('../../apps/web/src/');
const services = new Set(['product', 'feedback'].map(name => resolve(web, 'server', name + '.ts')));
const localOrigins = new Set(['dashboard/account/sign-in-methods', 'dashboard/notifications', 'dashboard/teams/[teamSlug]/activity']
  .map(file => resolve(web, 'pages/' + file + '.astro')));
export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  // The live page graph is shared. Keep the design build separate from production.
  devToolbar: { enabled: false },
  integrations: [react(), starlight({
    title: 'Platfolio', pagefind: false, prerender: false, disable404Route: true,
    // ComposeCode uses Astro's Code component outside the documentation renderer.
    expressiveCode: { removeUnusedThemes: false },
    components: { Search: path('../../packages/ui/src/components/GuideSearch.astro') },
  }), {
    name: 'platfolio:review',
    hooks: {
      'astro:config:setup'({ injectRoute, addWatchFile }) {
        for (const file of adapters) {
          if (existsSync(path('src/pages/'+file+'.astro'))) continue;
          injectRoute({ pattern: '/' + file.replace(/\/index$/, ''), entrypoint: web + 'pages/' + file + '.astro' });
        }
        // Astro coalesces simultaneous saves and retains the listening port. Register
        // server-only dependencies here, leaving product components on ordinary HMR.
        for (const dir of [path('../fixtures/'),path('src/server/')]) {
          for (const file of readdirSync(dir, {recursive:true})) {
            if (/\.(ts|html)$/.test(file)) addWatchFile(resolve(dir,file));
          }
        }
        for (const file of ['index', 'sitemap','openapi','mcp']) addWatchFile(path('../' + file + '.yaml'));
      },
    },
  }],
  vite: {
    // Keep the long-running viewer separate from builds, Astro checks and replay servers.
    // They can optimize React for different modes while the viewer is still serving modules.
    ...(process.env.npm_lifecycle_event === 'dev' ? { cacheDir: path('node_modules/.vite-viewer') } : {}),
    plugins: [{
      name: 'platfolio:fixture-transport',
      enforce: 'pre',
      configureServer(server) {
        server.watcher.add([path('../fixtures/'),path('../viewer/'),path('../../packages/ui/src/'),web]);
        server.watcher.add(['index','sitemap','openapi','mcp'].map(name=>path('../'+name+'.yaml')));
      },
      resolveId(id, importer) {
        if (importer?.endsWith('/spokes/[spokeId].astro') && id.endsWith('/server/session.ts')) return path('src/server/launch-session.ts');
        if (id==='@platfolio/workspaces/recovery-crypto' && importer && /(?:RailwayWorkspaceTokenForm|UpstreamRegistryForm|AppSecretForm|AppRecoveryForm)\.tsx/.test(importer)) return path('../fixtures/runtime/connection-input.ts');
        if (importer?.endsWith('/regions/dock.ts') && id==='@platfolio/ui/regions/capture.ts') return path('../fixtures/runtime/capture.ts');
        if (importer && resolve(dirname(importer),id) === resolve(web,'features/setup/vault-client.ts')) return path('../fixtures/runtime/vault-client.ts');
        if (importer && localOrigins.has(importer) && ['oidc','hub-sign-in'].some(name=>resolve(dirname(importer),id) === resolve(web,'server/'+name+'.ts'))) {
          return path('src/server/session.ts');
        }
        if (importer && resolve(dirname(importer),id) === resolve(web,'server/session-service.ts')) return path('src/server/session.ts');
        if (importer && services.has(resolve(dirname(importer),id))) return path('../fixtures/operations/product.ts');
      },
    }],
    resolve: { dedupe: ['react','react-dom','astro'] },
  },
});
