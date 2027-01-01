import { transform } from '@astrojs/compiler';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The original approved input schemas include Astro's CSS attribute names.
// Astro hashes the absolute filename for shared templates outside the site
// root. Keep each original key bound to exactly one template across checkouts.
const templates = {
  'components/deployment/AppAccessSettings.astro': 'data-astro-cid-xlay2tti',
  'components/deployment/IdentityProviderSetup.astro': 'data-astro-cid-ttinuybm',
  'components/deployment/ConfigurationValues.astro': 'data-astro-cid-bfgpdlwa',
  'views/pages/RegistryView.astro': 'data-astro-cid-ax6bzusd',
  'views/pages/SetupView.astro': 'data-astro-cid-mycuomrz',
  'views/SignInMethods.astro': 'data-astro-cid-4ulchlcc',
};
const ui = new URL('../../../../packages/ui/src/', import.meta.url);

export async function islandScopes(root = ui) {
  const keys: Record<string, string> = {};
  for (const [path, approved] of Object.entries(templates)) {
    const filename = fileURLToPath(new URL(path, root)).replaceAll('\\', '/');
    const { code } = await transform(readFileSync(new URL(path, ui), 'utf8'), {
      filename, normalizedFilename: filename, scopedStyleStrategy: 'attribute',
    });
    const attributes = new Set([...code.matchAll(/"(data-astro-cid-[a-z0-9]+)":\s*true/g)].map(m => m[1]!));
    const [key] = attributes;
    if (attributes.size !== 1 || !key || Object.hasOwn(keys,key) || Object.values(keys).includes(approved))
      throw Error('Missing or ambiguous Astro island scope for ' + path);
    keys[key] = approved;
  }
  return keys;
}
