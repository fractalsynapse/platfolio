import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { z } from 'zod';

const uuid = z.uuid();
const origin = z.string().refine((value) => {
  const url = URL.parse(value);
  return url?.origin === value && (url.protocol === 'https:' ||
    url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
});
const encoded = z.string().min(16).max(256).regex(/^[A-Za-z0-9_-]+$/);
const credential = z.strictObject({ hub: origin, site: origin, binding: uuid, privateKey: encoded, hubKey: encoded });
const proof = z.strictObject({
  iss: z.string().min(1).max(128), aud: origin, sub: uuid, iat: z.number().int(), exp: z.number().int(),
  jti: uuid, method: z.enum(['GET', 'POST']), path: z.string().startsWith('/').max(500),
  bodyDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/), requestKey: z.string().max(200).optional(),
});
type Proof = z.infer<typeof proof>;

export function managedUpdateSelectionDigest(selection: {
  expectedReleaseId: string; expectedPackageDigest: string; releaseId: string;
  packageDigest: string; recipeDigest: string; buildEvidenceDigest?: string;
}) {
  return updateDigest([selection.expectedReleaseId, selection.expectedPackageDigest, selection.releaseId,
    selection.packageDigest, selection.recipeDigest, selection.buildEvidenceDigest ?? null]).slice(7);
}
export type ManagedUpdateCredential = z.infer<typeof credential>;

const header = Buffer.from('{"alg":"EdDSA","typ":"JWT"}').toString('base64url');
const digest = (body: Uint8Array) => 'sha256:' + createHash('sha256').update(body).digest('hex');
export const updateDigest = (value: unknown) => digest(Buffer.from(JSON.stringify(value)));
const encodePublic = (key: KeyObject) => key.export({ type: 'spki', format: 'der' }).toString('base64url');
const publicKey = (key: string) => createPublicKey({ key: Buffer.from(key, 'base64url'), type: 'spki', format: 'der' });
const privateKey = (key: string) => createPrivateKey({ key: Buffer.from(key, 'base64url'), type: 'pkcs8', format: 'der' });

export function hubUpdateKey(secret: string) {
  const seed = createHmac('sha256', secret).update('platfolio-managed-workspace-update-reply-v1').digest();
  const key = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
  return createPrivateKey({ key, type: 'pkcs8', format: 'der' });
}

export function createManagedUpdateBinding(binding: string, hub: string, site: string, hubKey: KeyObject) {
  const pair = generateKeyPairSync('ed25519');
  return {
    publicKey: encodePublic(pair.publicKey),
    material: JSON.stringify(credential.parse({
      hub, site, binding, hubKey: encodePublic(createPublicKey(hubKey)),
      privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    })),
  };
}

export function readManagedUpdateCredential(value: string | undefined) {
  try {
    const data = credential.parse(JSON.parse(value ?? 'null'));
    if (privateKey(data.privateKey).asymmetricKeyType === 'ed25519' && publicKey(data.hubKey).asymmetricKeyType === 'ed25519') return data;
  } catch { /* Invalid deployment material cannot authorize an update. */ }
}

function writeToken(key: KeyObject, payload: object) {
  const body = header + '.' + Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + sign(null, Buffer.from(body), key).toString('base64url');
}

function parseToken(value: string) {
  if (value.length > 3300) return;
  const [algorithm, payload, signature, extra] = value.split('.');
  if (algorithm !== header || !payload || !signature || extra !== undefined ||
      !/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]{86}$/.test(signature)) return;
  const bytes = Buffer.from(signature, 'base64url');
  if (bytes.toString('base64url') !== signature) return;
  try {
    return { payload: JSON.parse(Buffer.from(payload, 'base64url').toString()) as unknown,
      signed: Buffer.from(algorithm + '.' + payload), signature: bytes };
  } catch { /* Keep malformed proof details private. */ }
}

export function readManagedUpdateProof(value: string) {
  const token = parseToken(value);
  const parsed = proof.safeParse(token?.payload);
  if (!token || !parsed.success) return;
  return { ...token, claims: parsed.data };
}
type ReadProof = NonNullable<ReturnType<typeof readManagedUpdateProof>>;
const timestamp = () => Math.trunc(Date.now() / 1000);
const live = (iat: number, exp: number) => iat <= timestamp() && exp > timestamp() && exp > iat && exp - iat <= 60;

export function verifyManagedUpdateProof(token: ReadProof, key: string, target: {
  audience: string; issuer: string; method: string; path: string; body: Uint8Array; requestKey: string | undefined;
}) {
  const { claims } = token;
  if (claims.aud !== target.audience || claims.iss !== target.issuer ||
      claims.method !== target.method || claims.path !== target.path ||
      claims.requestKey !== target.requestKey || claims.bodyDigest !== digest(target.body) ||
      !live(claims.iat, claims.exp)) return false;
  try {
    const signer = publicKey(key);
    return signer.asymmetricKeyType === 'ed25519' && verify(null, token.signed, signer, token.signature);
  } catch { return false; }
}

const reply = z.strictObject({
  kind: z.literal('managed-update-reply'), aud: z.string(), iss: origin, sub: uuid, jti: uuid,
  status: z.number().int(), digest: z.string(), iat: z.number().int(), exp: z.number().int(),
});
export const managedUpdateReplyHeader = 'Platfolio-Update-Proof';

export function signUpdateReply(key: KeyObject, request: Proof, status: number, body: string) {
  const iat = timestamp();
  return writeToken(key, { kind: 'managed-update-reply', aud: request.iss, iss: request.aud, sub: request.sub,
    jti: request.jti, status, digest: digest(Buffer.from(body)), iat, exp: iat + 60 });
}

export function managedUpdateClient(settings: ManagedUpdateCredential, installation: string, fetcher: typeof fetch) {
  const key = privateKey(settings.privateKey);
  const signer = publicKey(settings.hubKey);
  return async (path: string, method: 'GET' | 'POST', requestKey?: string, input?: unknown) => {
    const body = input === undefined ? '' : JSON.stringify(input);
    const iat = timestamp();
    const claims: Proof = {
      iss: installation, aud: settings.hub, sub: settings.binding, jti: randomUUID(), iat, exp: iat + 60,
      method, path, bodyDigest: digest(Buffer.from(body)), ...(requestKey ? { requestKey } : {}),
    };
    try {
      const response = await fetcher(new URL(path, settings.hub), {
        method, redirect: 'error', signal: AbortSignal.timeout(4500),
        headers: { Authorization: 'Bearer ' + writeToken(key, claims), ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(requestKey ? { 'Idempotency-Key': requestKey } : {}) },
        ...(body ? { body } : {}),
      });
      const text = await response.text();
      const token = parseToken(response.headers.get(managedUpdateReplyHeader) ?? '');
      const assertion = reply.safeParse(token?.payload);
      if (!token || !assertion.success || !verify(null, token.signed, signer, token.signature)) return;
      const data = assertion.data;
      if (data.aud !== installation || data.iss !== settings.hub || data.sub !== settings.binding || data.jti !== claims.jti ||
          data.status !== response.status || data.digest !== digest(Buffer.from(text)) || !live(data.iat, data.exp)) return;
      return { status: response.status, body: JSON.parse(text) as unknown };
    } catch { return; }
  };
}
