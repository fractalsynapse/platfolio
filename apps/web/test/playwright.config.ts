import { defineConfig } from '@playwright/test';

const appearances = ['light', 'dark'] as const;
const layouts = [
  ['wide', { width: 1440, height: 1050 }],
  ['compact', { width: 360, height: 800 }],
] as const;

export default defineConfig({
  testDir: './browser',
  reporter: process.env.GITHUB_ACTIONS === 'true' ? [['./ci-annotations.ts', { title: 'Catalog browser verification' }]] : 'list',
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173', trace: 'retain-on-failure',
    ...(process.env.PLAYWRIGHT_HUB_BROWSER_ARGS ? { launchOptions: { args: JSON.parse(process.env.PLAYWRIGHT_HUB_BROWSER_ARGS) as string[] } } : {}),
  },
  projects: layouts.flatMap(([layout, viewport]) => appearances.map((colorScheme) => ({
    name: `${layout}-${colorScheme}`, use: { viewport, colorScheme },
  }))),
});
