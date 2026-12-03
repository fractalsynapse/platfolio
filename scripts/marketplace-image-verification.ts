import { loadArtifactManifestGraph } from '../apps/control-plane/src/marketplace-artifacts.ts';

export async function verifyMarketplaceImage(reference: string, request: typeof fetch = fetch): Promise<void> {
  const match = /^(?:(docker\.io|ghcr\.io|quay\.io)\/)?([a-z0-9]+(?:[._-]+[a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-]+[a-z0-9]+)*)*):([A-Za-z0-9_][A-Za-z0-9_.-]{0,127})@(sha256:[a-f0-9]{64})$/.exec(reference);
  if (!match) throw new Error('Use a tagged and digest-pinned image from a supported public registry');
  const [, registry, path, tag, digest] = match;
  if (!path || !tag || !digest || path.length > 255) throw new Error('Invalid image reference');
  const [namespace] = path.split('/');
  if (!registry && path.includes('/') && (namespace?.includes('.') || namespace === 'localhost')) {
    throw new Error('The image registry is not supported');
  }
  const docker = !registry || registry === 'docker.io';
  const repo = docker && !path.includes('/') ? 'library/' + path : path;
  const host = docker ? 'registry-1.docker.io' : registry!;
  let bearer: string | undefined;
  const pull: typeof fetch = async (url, init) => {
    const options = { redirect: 'error', credentials: 'omit', signal: init?.signal ?? null } as const;
    const headers = new Headers(init?.headers);
    if (bearer) headers.set('authorization', bearer);
    const response = await request(url, { ...options, headers });
    if (response.status !== 401 || bearer) return response;
    await response.body?.cancel();
    // The selected registry determines the token origin and repository scope.
    const tokenUrl = new URL(docker ? 'https://auth.docker.io/token' : 'https://' + host + '/token');
    tokenUrl.searchParams.set('service', docker ? 'registry.docker.io' : host);
    tokenUrl.searchParams.set('scope', 'repository:' + repo + ':pull');
    const tokenResponse = await request(tokenUrl, options);
    if (!tokenResponse.ok) {
      await tokenResponse.body?.cancel();
      throw new Error('The image registry refused anonymous pull access');
    }
    const { token } = await tokenResponse.json() as { token?: unknown };
    if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/=-]{1,16384}$/.test(token)) throw new Error('Invalid public registry token');
    bearer = 'Bearer ' + token;
    headers.set('authorization', bearer);
    return request(url, { ...options, headers });
  };
  await loadArtifactManifestGraph('https://' + host, { repo, tag, digest }, pull);
}
