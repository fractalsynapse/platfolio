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
export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  // The live page graph is shared. Keep the design build separate from production.
  devToolbar: { enabled: false },
  integrations: [react(), starlight({
    title: 'Platfolio', pagefind: false, prerender: false, disable404Route: true,
    components: { Search: path('../../packages/ui/src/components/GuideSearch.astro') },
  }), {
    name: 'platfolio:review',
    hooks: {
      'astro:config:setup'({ injectRoute, addWatchFile }) {
        for (const file of adapters) {
          if (file === 'docs/[article]') continue;
          injectRoute({ pattern: '/' + file.replace(/\/index$/, ''), entrypoint: web + 'pages/' + file + '.astro' });
        }
        for (const file of ['index', 'sitemap','openapi','mcp']) addWatchFile(path('../' + file + '.yaml'));
      },
    },
  }],
  vite: {
    plugins: [{
      name: 'platfolio:fixture-transport',
      enforce: 'pre',
      configureServer(server) {
        server.watcher.add([path('../fixtures/'),path('../viewer/'),path('../../packages/ui/src/'),web]);
        server.watcher.add(['index','sitemap','openapi','mcp'].map(name=>path('../'+name+'.yaml')));
      },
      handleHotUpdate({ file, server }) {
        // These server-only inputs are loaded by Astro middleware outside the page graph.
        if (file.startsWith(path('../fixtures/')) || file.startsWith(path('src/server/')) ||
            ['index','sitemap','openapi','mcp'].some(name=>file===path('../'+name+'.yaml'))) {
          void server.restart();
          return [];
        }
      },
      resolveId(id, importer) {
        if (importer === resolve(web,'pages/dashboard/notifications.astro') && id === '../../server/oidc.ts') return path('src/server/session.ts');
        if (importer && resolve(dirname(importer),id) === resolve(web,'server/session-service.ts')) return path('src/server/session.ts');
        if (importer && services.has(resolve(dirname(importer),id))) return path('../fixtures/operations/product.ts');
      },
    }],
    resolve: { dedupe: ['react','react-dom','astro'] },
  },
});
