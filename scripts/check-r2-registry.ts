// Exercise the exact Distribution image and a private, isolated object prefix before a hosted cutover.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { parse } from 'yaml';
import { artifactBlobRedirect, artifactR2Config } from '../apps/control-plane/src/marketplace-artifacts.ts';

const r2 = artifactR2Config(process.env);
if (r2) {
  const access = process.env.PLATFOLIO_ARTIFACT_R2_ACCESS_KEY_ID;
  const key = process.env.PLATFOLIO_ARTIFACT_R2_SECRET_ACCESS_KEY;
  if (!access || !key) throw new Error('Set the staging R2 object credentials before checking the registry.');
  const compose = parse(readFileSync(new URL('../compose.marketplace-artifacts.yaml', import.meta.url), 'utf8')) as {
    services: Record<string, { image: string }>;
  };
  const image = compose.services['artifact-backend']!.image;
  const prefix = 'platfolio-storage-probe';
  const environment = {
    'REGISTRY_STORAGE': 's3',
    'REGISTRY_STORAGE_S3_REGION': 'auto',
    'REGISTRY_STORAGE_S3_REGIONENDPOINT': r2.origin,
    'REGISTRY_STORAGE_S3_FORCEPATHSTYLE': 'true',
    'REGISTRY_STORAGE_S3_BUCKET': r2.bucket,
    'REGISTRY_STORAGE_S3_ROOTDIRECTORY': '/' + prefix,
    'REGISTRY_STORAGE_S3_ACCESSKEY': access,
    'REGISTRY_STORAGE_S3_SECRETKEY': key,
  };
  const docker = (args: string[]) => execFileSync('docker', args, {
    encoding: 'utf8', env: { ...process.env, ...environment }, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const digest = (bytes: Buffer) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  let container: string | undefined;
  let step = 'start Distribution';
  try {
    container = docker(['run', '--detach', '--rm', '--publish', '127.0.0.1::5000',
      ...Object.keys(environment).flatMap((name) => ['--env', name]), image]);
    const origin = 'http://' + docker(['port', container, '5000/tcp']);
    const request = (path: string, init?: RequestInit) =>
      fetch(new URL(path, origin), { ...init, redirect: 'manual', signal: AbortSignal.timeout(25_000) });

    step = 'wait for Distribution readiness';
    let ready = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      const response = await request('/v2/').catch(() => undefined);
      await response?.body?.cancel();
      if (response?.status === 200) { ready = true; break; }
      await setTimeout(250);
    }
    if (!ready) throw new Error('Registry did not start');

    const repo = '/v2/' + prefix;
    const config = Buffer.from(JSON.stringify({ architecture: 'amd64', os: 'linux', config: {},
      rootfs: { type: 'layers', diff_ids: [] } }));
    const pin = digest(config);
    step = 'write an OCI blob to the private R2 bucket';
    const start = await request(repo + '/blobs/uploads/', { method: 'POST' });
    const location = start.headers.get('location');
    await start.body?.cancel();
    if (start.status !== 202 || !location) throw new Error('Upload did not start');
    const upload = new URL(location, origin);
    if (upload.origin !== origin || !upload.pathname.startsWith(repo + '/blobs/uploads/')) throw new Error('Unexpected upload location');
    upload.searchParams.set('digest', pin);
    const uploaded = await request(upload.href, { method: 'PUT', body: config, headers: { 'content-type': 'application/octet-stream' } });
    await uploaded.body?.cancel();
    if (uploaded.status !== 201) throw new Error('Blob was not uploaded');

    step = 'write and read back the OCI manifest';
    const mediaType = 'application/vnd.oci.image.manifest.v1+json';
    const manifest = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType,
      config: { mediaType: 'application/vnd.oci.image.config.v1+json', size: config.length, digest: pin }, layers: [] }));
    const published = await request(repo + '/manifests/probe', { method: 'PUT', body: manifest, headers: { 'content-type': mediaType } });
    await published.body?.cancel();
    if (published.status !== 201 || published.headers.get('docker-content-digest') !== digest(manifest)) throw new Error('Manifest was not written');
    const read = await request(repo + '/manifests/' + digest(manifest), { headers: { accept: mediaType } });
    if (!read.ok || digest(Buffer.from(await read.arrayBuffer())) !== digest(manifest)) throw new Error('Manifest did not round trip');

    step = 'read the exact OCI blob directly through a signed R2 URL';
    for (const method of ['HEAD', 'GET']) {
      const response = await request(repo + '/blobs/' + pin, { method });
      const target = artifactBlobRedirect(response.headers.get('location'), pin);
      await response.body?.cancel();
      if (response.status !== 307 || !target || target.origin !== r2.origin ||
          !target.pathname.startsWith('/' + r2.bucket + '/' + prefix + '/')) throw new Error('Wrong signed storage location');
      const blob = await fetch(target, { method, redirect: 'error', signal: AbortSignal.timeout(25_000) });
      if (!blob.ok || Number(blob.headers.get('content-length')) !== config.length ||
          method === 'GET' && digest(Buffer.from(await blob.arrayBuffer())) !== pin) throw new Error('Blob did not round trip');
    }
    console.log('Verified Distribution OCI push and direct signed HEAD and GET against the private R2 bucket.');
  } catch {
    throw new Error('R2 registry preflight failed while attempting to ' + step + '. The Railway registry has not been changed.');
  } finally {
    if (container) docker(['stop', container]);
  }
}
