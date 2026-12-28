// Build the production routes in isolation. Only this local test build registers
// the server-side input adapter. The ordinary web bundle never imports it.
import { fileURLToPath } from 'node:url';
import web from '../../../../apps/web/astro.config.mjs';

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
export default {
  ...web,
  outDir: here('../../../../test-results/ui-state-web/'),
  integrations: [
    ...web.integrations,
    {
      name: 'platfolio:state-inputs',
      hooks: {
        'astro:config:setup'({ addMiddleware }) {
          addMiddleware({ order: 'post', entrypoint: here('./state-middleware.ts') });
        },
      },
    },
  ],
  vite: {
    ...web.vite,
    plugins: [
      ...web.vite.plugins,
      {
        name: 'platfolio:synthetic-display',
        enforce: 'pre',
        resolveId(id, importer) {
          if (importer?.endsWith('/regions/dock.ts') && id === '@platfolio/ui/regions/capture.ts')
            return here('../../../fixtures/runtime/capture.ts');
        },
      },
    ],
  },
};
