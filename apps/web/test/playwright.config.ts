import { defineConfig } from '@playwright/test';
import { browserViews } from './browser-views.ts';

const pairingSpec = '**/marketplace-pairing.spec.ts';

export default defineConfig({
  testDir: './browser',
  reporter: process.env.GITHUB_ACTIONS === 'true' ? [['./ci-annotations.ts', { title: 'Catalog browser verification' }]] : 'list',
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173', trace: 'retain-on-failure',
    ...(process.env.PLAYWRIGHT_HUB_BROWSER_ARGS ? { launchOptions: { args: JSON.parse(process.env.PLAYWRIGHT_HUB_BROWSER_ARGS) as string[] } } : {}),
  },
  projects: [
    ...browserViews.map(view => ({ ...view, testIgnore: pairingSpec })),
    { name: 'marketplace-pairing', testMatch: pairingSpec, workers: 1 },
  ],
});
