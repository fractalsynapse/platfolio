import { GITHUB_CONNECTION_CALLBACK, githubConnectionConfig, githubConnectionOwner, githubRegistrationManifest, githubRegistrationTarget }
  from '../../contracts/src/github-connection.ts';

export function githubBrowserRegistration(href: string, resource: string, siteOrigin: string, apiOrigin: string, path: string) {
  const url = URL.parse(href);
  const state = url?.searchParams.get('state');
  const owner = githubConnectionOwner(resource);
  if (!url || !owner || !state || !/^[A-Za-z0-9_-]{43}$/.test(state)) return;
  const config = githubConnectionConfig(owner, state, siteOrigin, new URL(GITHUB_CONNECTION_CALLBACK, apiOrigin).href,
    new URL(path, siteOrigin).href);
  if (href !== githubRegistrationTarget(config, state)) return;
  return { href, manifest: JSON.stringify(githubRegistrationManifest(config)) };
}
