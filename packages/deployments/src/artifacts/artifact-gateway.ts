import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http';
import { request as httpRequest, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { pipeline } from 'node:stream/promises';
import { artifactBlobRedirect, readArtifactGraph, verifyArtifactGrant,
  type ArtifactConfig, type ArtifactImage } from './marketplace-artifacts.ts';

import { bindArtifactIntake } from './artifact-intake.ts';
import { artifactIntakeRepository, verifyArtifactIntakeGrant } from './artifact-intake-grant.ts';

function registryError(response: ServerResponse, status: number, code: string) {
  response.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'docker-distribution-api-version': 'registry/2.0',
    ...(status === 401 ? { 'www-authenticate': 'Basic realm="Platfolio artifact registry"' } : {}),
  });
  response.end(JSON.stringify({ errors: [{ code, message: status === 401 ? 'Registry authorization required' : 'Artifact unavailable' }] }));
}

export function createArtifactGateway(config: ArtifactConfig, now = Date.now) {
  return createServer(artifactRegistryListener(config, now));
}

export function artifactRegistryListener(config: ArtifactConfig, now = Date.now): RequestListener {
  return registryListener(config, (authorization) => {
    const time = now();
    return verifyArtifactIntakeGrant(config, authorization, time) ?? verifyArtifactGrant(config, authorization, time);
  });
}

type RegistryAccess = { operation: 'push'; namespace: string } |
  { operation: 'pull'; namespace: string; images: readonly ArtifactImage[] } |
  { operation: 'fleet-pull'; images: readonly Pick<ArtifactImage, 'repo' | 'digest'>[] } |
  { operation: 'ci'; repository: string; readOnly?: boolean } |
  { operation: 'intake'; image: ArtifactImage };

const writableRepository = /^(?:(?:platfolio\/[a-f0-9]{64}\/)?releases\/[a-z0-9-]+\/[0-9.]+\/[a-z0-9_-]+|platfolio\/[a-f0-9]{64}\/projects\/[a-z0-9_-]+(?:[/.][a-z0-9_-]+)*)$/;
const approvedRegistryRepository = /^approved\/[a-f0-9]{64}\/[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const retainedUpstreamRepository = /^platfolio\/[a-f0-9]{64}\/upstream\/[a-f0-9]{24}\/[a-f0-9]{24}$/;

type RegistryConfig = Pick<ArtifactConfig, 'origin' | 'backend' | 'r2'> & { backendAuthorization?: string };
type Authorize = (authorization: string | undefined) => RegistryAccess | undefined | Promise<RegistryAccess | undefined>;

export function createRegistryGateway(config: RegistryConfig, authorize: Authorize) {
  return createServer(registryListener(config, authorize));
}

function registryListener(config: RegistryConfig, authorize: Authorize): RequestListener {
  const backendHeaders = new Headers(config.backendAuthorization ? { authorization: config.backendAuthorization } : {});
  const graphs = new Map<string, ReturnType<typeof readArtifactGraph>>();
  const allowsArtifactIntake = bindArtifactIntake(config.backend, backendHeaders);
  return (request, response) => {
    void handle(request, response).catch(() => {
      if (!response.headersSent) registryError(response, 502, 'UNKNOWN');
      else response.destroy();
    });
  };

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', config.origin);
    if (url.origin !== config.origin) return registryError(response, 404, 'NAME_UNKNOWN');
    if (request.method === 'GET' && url.pathname === '/status') {
      const backend = await fetch(new URL('/v2/', config.backend), { headers: backendHeaders, redirect: 'error', signal: AbortSignal.timeout(3_000) });
      await backend.body?.cancel();
      response.writeHead(backend.ok ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify({ status: backend.ok ? 'ok' : 'unavailable' }));
      return;
    }
    const access = await authorize(request.headers.authorization);
    if (!access) return registryError(response, 401, 'UNAUTHORIZED');
    if (url.pathname === '/v2/' && (request.method === 'GET' || request.method === 'HEAD')) {
      response.writeHead(200, { 'docker-distribution-api-version': 'registry/2.0', 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end('{}');
      return;
    }
    const match = /^\/v2\/([a-z0-9._/-]+)\/(manifests|blobs)\/([A-Za-z0-9:_.-]+(?:\/[A-Za-z0-9-]*)?)$/.exec(url.pathname);
    if (!match) return registryError(response, 404, 'NAME_UNKNOWN');
    const repo = match[1]!;
    const kind = match[2] === 'manifests' ? 'manifests' : 'blobs';
    const reference = match[3]!;
    if (access.operation === 'intake') {
      if (!artifactIntakeRepository.test(repo) || access.image.repo !== repo ||
          !await allowsArtifactIntake({ image: access.image,
            method: request.method, reference, kind, url, contentLength: request.headers['content-length'],
            transferEncoding: request.headers['transfer-encoding'] })) return registryError(response, 404, 'NAME_UNKNOWN');
      return proxy(request, response, backendRequest(url), kind === 'blobs' ? reference : undefined);
    }
    const read = request.method === 'GET' || request.method === 'HEAD';
    if (access.operation === 'fleet-pull') {
      if (!read || !/^sha256:[a-f0-9]{64}$/.test(reference) || url.search) return registryError(response, 404, 'NAME_UNKNOWN');
      for (const image of access.images) {
        if (image.repo !== repo) continue;
        const graph = await graphFor({ ...image, tag: '' });
        if (graph[kind].has(reference)) {
          const current = await authorize(request.headers.authorization);
          if (current?.operation !== 'fleet-pull' ||
              !current.images.some(pin => pin.repo === image.repo && pin.digest === image.digest)) {
            return registryError(response, 401, 'UNAUTHORIZED');
          }
          return proxy(request, response, new URL(`/v2/${repo}/${kind}/${reference}`, config.backend));
        }
      }
      return registryError(response, 404, 'NAME_UNKNOWN');
    }
    if (!writableRepository.test(repo) && !(access.operation === 'pull' && (retainedUpstreamRepository.test(repo) || approvedRegistryRepository.test(repo)))) {
      return registryError(response, 404, 'NAME_UNKNOWN');
    }
    if (access.operation === 'ci' ? repo !== access.repository : !repo.startsWith(access.namespace + '/')) {
      return registryError(response, 404, 'NAME_UNKNOWN');
    }
    if (access.operation === 'ci' && access.readOnly && !read) return registryError(response, 404, 'NAME_UNKNOWN');
    if (access.operation === 'pull') {
      const image = access.images.find((candidate) => candidate.repo === repo);
      if (!read || !image) return registryError(response, 404, 'NAME_UNKNOWN');
      const selected = kind === 'manifests' && reference === image.tag ? image.digest : reference;
      if (kind !== 'manifests' || selected !== image.digest) {
        if (!(await graphFor(image))[kind].has(selected)) return registryError(response, 404, kind === 'manifests' ? 'MANIFEST_UNKNOWN' : 'BLOB_UNKNOWN');
      }
      return proxy(request, response, new URL(`/v2/${repo}/${kind}/${selected}`, config.backend), kind === 'blobs' ? selected : undefined);
    }

    const upload = kind === 'blobs' && /^uploads\/[A-Za-z0-9-]*$/.test(reference);
    const write = (kind === 'manifests' && request.method === 'PUT') ||
      (upload && ['POST', 'PATCH', 'PUT'].includes(request.method ?? ''));
    if (!read && !write) return registryError(response, 404, 'NAME_UNKNOWN');
    // A client may hint at a cross-repository mount. Falling back to an upload keeps the publisher
    // credential confined to the one authorized release namespace.
    return proxy(request, response, backendRequest(url), read && kind === 'blobs' ? reference : undefined);
  }

  function graphFor(image: ArtifactImage) {
    const key = image.repo + '@' + image.digest;
    const cached = graphs.get(key);
    if (cached) return cached;
    if (graphs.size >= 128) graphs.delete(graphs.keys().next().value!);
    const graph = readArtifactGraph(config.backend, image, fetch, backendHeaders);
    graphs.set(key, graph);
    void graph.catch(() => { if (graphs.get(key) === graph) graphs.delete(key); });
    return graph;
  }

  function backendRequest(url: URL) {
    const target = new URL(url.pathname, config.backend);
    for (const parameter of ['_state', 'digest']) {
      const value = url.searchParams.get(parameter);
      if (value) target.searchParams.set(parameter, value);
    }
    return target;
  }

  function proxy(request: IncomingMessage, response: ServerResponse, target: URL, blobDigest?: string) {
    const transport = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const headers: RequestOptions['headers'] = {};
    if (config.backendAuthorization) headers.authorization = config.backendAuthorization;
    for (const name of ['accept', 'content-type', 'content-length', 'content-range', 'range']) {
      const value = request.headers[name];
      if (value !== undefined) headers[name] = value;
    }
    return new Promise<void>((resolve, reject) => {
      const outgoing = transport(target, { method: request.method, headers }, (upstream) => {
        if (upstream.statusCode === 307 && config.r2 && blobDigest) {
          const download = artifactBlobRedirect(upstream.headers.location ?? null, blobDigest, config.r2);
          if (download) {
            upstream.resume();
            response.writeHead(307, { location: download.href, 'cache-control': 'private, no-store' });
            response.end();
            resolve();
            return;
          }
        }
        if (!upstream.statusCode || (upstream.statusCode >= 300 && upstream.statusCode < 400)) {
          upstream.resume();
          reject(new Error('The registry backend returned an unsupported redirect'));
          return;
        }
        const { location, ...upstreamHeaders } = upstream.headers;
        const forwarded: Record<string, string | string[]> = { 'cache-control': 'private, no-store' };
        for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'docker-distribution-api-version',
          'docker-content-digest', 'docker-upload-uuid', 'range']) {
          if (upstreamHeaders[name] !== undefined) forwarded[name] = upstreamHeaders[name];
        }
        if (location) {
          const next = new URL(location, config.backend);
          if (next.origin !== config.backend || !next.pathname.startsWith('/v2/')) {
            upstream.resume();
            reject(new Error('Invalid registry backend location'));
            return;
          }
          forwarded.location = next.pathname + next.search;
        }
        response.writeHead(upstream.statusCode, forwarded);
        void pipeline(upstream, response).then(resolve, reject);
      });
      outgoing.setTimeout(30_000, () => outgoing.destroy(new Error('Registry upstream timed out')));
      outgoing.on('error', reject);
      request.on('aborted', () => outgoing.destroy());
      response.on('close', () => { if (!response.writableFinished) outgoing.destroy(); });
      request.pipe(outgoing);
    });
  }
}
