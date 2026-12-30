import { documentation } from './docs.mjs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';

export default defineConfig({
  output: 'server',
  // The runtime checks unsafe methods against the exact origin serving the request.
  security: { checkOrigin: false },
  devToolbar: { enabled: false },
  adapter: node({ mode: 'standalone' }),
  integrations: [react(), ...documentation()],
  vite: {
    // CI fixtures share a checkout and regenerate Astro's local metadata.
    ...(process.env.CI === 'true' ? { server: { hmr: false, watch: null } } : {}),
    plugins: [{
      name: 'platfolio:standalone-server',
      apply: 'build',
      config: () => ({ ssr: { noExternal: true } }),
    }],
    ...(process.env.PLATFOLIO_WEB_CACHE_DIR ? { cacheDir: process.env.PLATFOLIO_WEB_CACHE_DIR } : {}),
  },
});
