import { writeFileSync } from 'node:fs';
import { issuer } from './server.ts';
import { contexts } from '../../../fixtures/scenarios/identity.ts';

// Only the authoring command can write offline examples. Parity tests always
// start a separate issuer and compare against the files already on disk.
const service = await issuer();
try {
  for (const key of new Set(Object.values(contexts))) {
    const response = await fetch(service.origin + '/realms/platfolio/design/' + key, { redirect: 'error' });
    if (!response.ok) throw Error('Missing Keycloak context ' + key);
    const html = (await response.text())
      .replace(/<script\b[^]*?<\/script>/gi, '')
      .replace(/ on[a-z]+="[^"]*"/gi, '')
      .replaceAll(/\/resources\/[^/]+\/login\/platfolio\//g, '/identity-assets/')
      .replace(/\btab_id=[\w-]+/g, 'tab_id=fixture')
      .replaceAll(service.origin, '')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!html.includes('id="kc-page-title"') || /session_code=|<script|execution=|127\.0\.0\.1/i.test(html))
      throw Error('Unsafe or incomplete identity example ' + key);
    writeFileSync('design/fixtures/identity/' + key + '.html', html + '\n');
  }
} finally {
  service.close();
}
