import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
export const digest = (s: Buffer | string) => createHash('sha256').update(s).digest('hex');
export function inputs(base = '.') {
  const dirs = [
    'apps/web/src',
    'packages/ui/src',
    'apps/identity/themes',
    'design/nav/test/issuer',
    'design/nav/test/ui-parity',
    'design/fixtures',
    'design/nav/src',
    'design/viewer',
    'integrations',
  ];
  const files = [
    'pnpm-lock.yaml',
    'apps/identity/Dockerfile',
    'design/nav/pages.mjs',
    ...['behavior','returns'].map(name=>'design/verification/'+name+'.json').filter(path=>existsSync(join(base,path))),
    'design/ui-approved.json',
    'design/ui-components.json',
    'design/nav/test/server.ts',
    'design/nav/routes.mjs',
    'design/nav/astro.config.mjs',
    'apps/web/astro.config.mjs',
    'apps/web/docs.mjs',
    ...['index', 'openapi', 'sitemap', 'mcp'].map((s) => 'design/' + s + '.yaml'),
  ];
  for (const dir of dirs) {
    for (const name of readdirSync(join(base, dir), { encoding: 'utf8', recursive: true })) {
      if (dir === 'integrations' && !name.includes('/web/')) continue;
      if (
        /\.(?:[cm]?[jt]sx?|astro|mdx?|json|css|html|svg|png|ico|webp|ftl|properties|sh|java|woff2?)$/.test(
          name,
        )
      )
        files.push(join(dir, name));
    }
  }
  return digest(JSON.stringify(files.sort().map((file) => [file, digest(readFileSync(join(base, file)))])));
}
