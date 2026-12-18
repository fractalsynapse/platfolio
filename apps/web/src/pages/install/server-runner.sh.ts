import type { APIRoute } from 'astro';
import bootstrap from '../../../../../integrations/server/runner/packaging/legacy-installer.sh?raw';
import packageFamily from '../../../../../integrations/server/runner/packaging/package-family.sh?raw';

function https(value: unknown, originOnly: boolean) {
  if (typeof value !== 'string') return;
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      originOnly && url.origin !== value || !originOnly && url.pathname.endsWith('/')) return;
  return value;
}

const quoted = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const publicKey = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;

export const GET: APIRoute = ({ locals }) => {
  if (locals.gateway.role !== 'hub') return new Response(null, { status: 404 });
  try {
    const settings = JSON.parse(process.env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP ?? 'null');
    const release = https(settings?.releaseOrigin, false);
    const hub = https(process.env.PLATFOLIO_SITE_ORIGIN, true);
    const api = https(process.env.PLATFOLIO_URL, true);
    const releaseKey = publicKey(settings?.releaseKey);
    const jobKey = publicKey(settings?.jobKey);
    if (release && hub && api && releaseKey && jobKey) return new Response([
      '#!/bin/sh', 'release_origin=' + quoted(release), 'hub_origin=' + quoted(hub), 'hub_api=' + quoted(api),
      'release_key=' + quoted(releaseKey), 'job_key=' + quoted(jobKey), packageFamily, bootstrap,
    ].join('\n'), { headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' } });
  } catch { /* An unconfigured hub cannot serve a trusted installer. */ }
  return new Response('The published Server runner installer is unavailable on this hub.\n', {
    status: 503, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
