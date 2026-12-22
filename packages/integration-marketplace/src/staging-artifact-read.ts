import { r2Origin, signR2Read } from '../../deployments/src/artifacts/r2-read.ts';

export function stagingR2Base(storage: { endpointUrl: string; bucket: string; prefix: string }) {
  if (!r2Origin.test(storage.endpointUrl)) throw new Error('Use the dedicated R2 S3 endpoint.');
  return new URL('/' + storage.bucket + '/' + storage.prefix, storage.endpointUrl).href;
}

/** Add the reader grant only to the exact staging artifact directory. */
export function stagingArtifactReader(base: string, accessKeyId: string | undefined, secretAccessKey: string | undefined,
    request: typeof fetch = fetch): typeof fetch {
  const scope = new URL(base);
  if (!r2Origin.test(scope.origin)) {
    if (accessKeyId || secretAccessKey) throw new Error('The staging reader requires an R2 artifact directory.');
    return request;
  }
  if (typeof accessKeyId !== 'string' || !/^[a-f0-9]{32}$/i.test(accessKeyId) ||
      typeof secretAccessKey !== 'string' || !/^[a-f0-9]{64}$/i.test(secretAccessKey) ||
      scope.username || scope.password || scope.search || scope.hash ||
      !/^\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\/(?:[A-Za-z0-9_-]+\/)+$/.test(scope.pathname)) {
    throw new Error('Configure the staging R2 directory and its read-only grant together.');
  }
  const grant = { accessKeyId, secretAccessKey };
  return (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return request(input, init);
    if (input instanceof Request || init?.body != null || init?.headers ||
        (init?.method !== undefined && init.method !== 'GET') ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(url.pathname.slice(scope.pathname.length))) {
      throw new Error('Use a read of one exact staging candidate artifact.');
    }
    return request(url, { signal: init?.signal ?? null, redirect: 'error', headers: signR2Read(url, 'GET', grant) });
  };
}
