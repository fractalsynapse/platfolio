import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { artifactDigestPattern } from './artifact-manifest.ts';
import { registryAuthorization, type ArtifactConfig, type ArtifactImage } from './marketplace-artifacts.ts';

const namespacePattern = /^intake\/[a-f0-9]{64}$/;
export const artifactIntakeRepository = /^intake\/[a-f0-9]{64}\/[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const hashPattern = /^[a-f0-9]{64}$/;
const maxImages = 100;
const maxDepth = 7;
const maxLifetime = 15 * 60_000;

type ImageLeaf = Pick<ArtifactImage, 'repo' | 'digest'>;
type ProofStep = { neighbor: string; left: boolean };
type IntakeGrant = { namespace: string; root: string; expires: number };

function hash(parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function leaf(image: ImageLeaf) {
  return hash(['platfolio:intake-image:v1', image.repo, image.digest]);
}

function combine(left: string, right: string) {
  return hash(['platfolio:intake-branch:v1', left, right]);
}

function inNamespace(namespace: string, image: ImageLeaf) {
  return artifactIntakeRepository.test(image.repo) && image.repo.startsWith(namespace + '/') && artifactDigestPattern.test(image.digest);
}

function imageTree(namespace: string, images: readonly ImageLeaf[]) {
  const sorted = [...images].sort((a, b) => a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : 0);
  if (!namespacePattern.test(namespace) || !sorted.length || sorted.length > maxImages ||
      new Set(sorted.map(({ repo }) => repo)).size !== sorted.length || sorted.some((image) => !inNamespace(namespace, image))) {
    throw new Error('Use one approved digest per intake repository');
  }
  const levels = [sorted.map(leaf)];
  while (levels.at(-1)!.length > 1) {
    const children = levels.at(-1)!;
    const next: string[] = [];
    for (let i = 0; i < children.length; i += 2) next.push(combine(children[i]!, children[i + 1] ?? children[i]!));
    levels.push(next);
  }
  return { sorted, levels, root: levels.at(-1)![0]! };
}

function sign(key: string, payload: string) {
  return createHmac('sha256', key).update('platfolio:artifact-intake:v1.' + payload).digest('base64url');
}

export function issueArtifactIntakeGrant(config: Pick<ArtifactConfig, 'origin' | 'key'>, namespace: string,
  images: readonly ImageLeaf[], { now = Date.now(), approvedUntil = now + maxLifetime }: { now?: number; approvedUntil?: number } = {}) {
  const { root } = imageTree(namespace, images);
  const expires = Math.min(approvedUntil, now + maxLifetime);
  if (!Number.isSafeInteger(expires) || expires <= now) throw new Error('The intake approval has expired');
  const payload = Buffer.from(JSON.stringify({ namespace, root, expires } satisfies IntakeGrant)).toString('base64url');
  return { expiresAt: new Date(expires).toISOString(), transfer: {
    registry: config.origin, username: 'platfolio', token: payload + '.' + sign(config.key, payload),
  } };
}

export function artifactIntakeAuthorization(transfer: { username: string; token: string }, namespace: string,
  images: readonly ImageLeaf[], image: ImageLeaf) {
  if (transfer.username !== 'platfolio') throw new Error('The hub returned an invalid intake credential');
  const { sorted, levels } = imageTree(namespace, images);
  let index = sorted.findIndex(({ repo, digest }) => repo === image.repo && digest === image.digest);
  if (index < 0) throw new Error('The image is outside this approved intake');
  const steps: ProofStep[] = [];
  for (const level of levels.slice(0, -1)) {
    steps.push({ neighbor: level[index ^ 1] ?? level[index]!, left: index % 2 === 1 });
    index = Math.floor(index / 2);
  }
  const proof = Buffer.from(JSON.stringify({ repo: image.repo, digest: image.digest, steps })).toString('base64url');
  return registryAuthorization({ username: transfer.username, password: transfer.token + '.' + proof });
}

export function verifyArtifactIntakeGrant(config: Pick<ArtifactConfig, 'key'>, authorization: string | undefined, now: number) {
  if (!authorization?.startsWith('Basic ') || authorization.length > 4096) return;
  const match = /^platfolio:([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]+)$/
    .exec(Buffer.from(authorization.slice(6), 'base64').toString('utf8'));
  if (!match) return;
  const payload = match[1]!;
  const signature = match[2]!;
  const proof = match[3]!;
  if (!timingSafeEqual(Buffer.from(sign(config.key, payload)), Buffer.from(signature))) return;
  try {
    const { namespace, root, expires } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as IntakeGrant;
    const { steps, repo, digest } = JSON.parse(Buffer.from(proof, 'base64url').toString('utf8')) as ImageLeaf & { steps: ProofStep[] };
    if (typeof namespace !== 'string' || !namespacePattern.test(namespace) || typeof root !== 'string' || !hashPattern.test(root) ||
        !Number.isSafeInteger(expires) || expires <= now || typeof repo !== 'string' || typeof digest !== 'string' ||
        !inNamespace(namespace, { repo, digest }) || !Array.isArray(steps) || steps.length > maxDepth) return;
    let node = leaf({ repo, digest });
    for (const step of steps) {
      if (typeof step?.left !== 'boolean' || typeof step.neighbor !== 'string' || !hashPattern.test(step.neighbor)) return;
      node = step.left ? combine(step.neighbor, node) : combine(node, step.neighbor);
    }
    if (node === root) return { operation: 'intake' as const, image: { repo, digest, tag: digest } };
  } catch { return; }
}
