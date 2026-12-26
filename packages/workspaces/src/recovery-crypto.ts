import { appRecoveryPurpose } from '../../contracts/src/app-recovery-handoff.ts';

type RecoveryAction = 'initialize' | 'unlock' | 'migrate_seal';

const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };
const encode = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = (bytes: string) => Uint8Array.from(atob(bytes), (character) => character.charCodeAt(0));

export async function makeVaultOwnerKey() {
  const key = await crypto.subtle.generateKey({ ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
  return { publicKey: encode(await crypto.subtle.exportKey('spki', key.publicKey)),
    privateKey: encode(await crypto.subtle.exportKey('pkcs8', key.privateKey)) };
}

const importOwnerPrivateKey = (privateKey: string) =>
  crypto.subtle.importKey('pkcs8', decode(privateKey), rsa, false, ['decrypt']);

export async function verifyVaultOwnerKeyPair(publicKey: string, privateKey: string) {
  const [publicPart, privatePart] = await Promise.all([
    crypto.subtle.importKey('spki', decode(publicKey), rsa, false, ['encrypt']),
    importOwnerPrivateKey(privateKey),
  ]);
  const algorithm = publicPart.algorithm;
  if (!('modulusLength' in algorithm) || algorithm.modulusLength !== 3072) throw new Error('Invalid Vault owner key');
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const sealed = await crypto.subtle.encrypt(rsa.name, publicPart, challenge);
  const opened = new Uint8Array(await crypto.subtle.decrypt(rsa.name, privatePart, sealed));
  if (opened.length !== challenge.length || !opened.every((byte, index) => byte === challenge[index])) {
    throw new Error('Invalid Vault owner key pair');
  }
}

export async function decryptVaultRecovery(privateKey: string, encrypted: string) {
  const key = await importOwnerPrivateKey(privateKey);
  return new TextDecoder().decode(await crypto.subtle.decrypt('RSA-OAEP', key, decode(encrypted)));
}

async function encryptWorkerHandoff(workerPublicKey: string, purpose: string, value: string) {
  const worker = await crypto.subtle.importKey('spki', decode(workerPublicKey), rsa, false, ['wrapKey']);
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const [wrapped, payload] = await Promise.all([
    crypto.subtle.wrapKey('raw', key, worker, 'RSA-OAEP'),
    crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(purpose) }, key, new TextEncoder().encode(value)),
  ]);
  return ['v1', encode(wrapped), encode(iv), encode(payload)].join('.');
}

export const encryptVaultHandoff = (workerPublicKey: string, action: RecoveryAction, value: string) =>
  encryptWorkerHandoff(workerPublicKey, 'platfolio-vault:' + action, value);

export const encryptRegistryHandoff = (workerPublicKey: string,
  input: { origin: string; repository: string; digest: string; username: string; password: string }) =>
  encryptWorkerHandoff(workerPublicKey, 'platfolio-registry:attach', JSON.stringify(input));

type AppSecretAddress = { teamId: string; appId: string; environment: string; name: string; requestKey: string };

export function appSecretPurpose({ teamId, appId, environment, name, requestKey }: AppSecretAddress) {
  return JSON.stringify(['platfolio-app-secret', teamId, appId, environment, name, requestKey]);
}

export const encryptAppSecret = (workerPublicKey: string, address: AppSecretAddress, value: string) =>
  encryptWorkerHandoff(workerPublicKey, appSecretPurpose(address), value);

type RailwayWorkspaceHandoff = { teamId: string; workspaceId: string; requestKey: string };

export function railwayWorkspaceTokenPurpose({ teamId, workspaceId, requestKey }: RailwayWorkspaceHandoff) {
  return JSON.stringify(['platfolio-railway-workspace-token', teamId, workspaceId, requestKey]);
}

export const encryptRailwayWorkspaceToken = (workerPublicKey: string, address: RailwayWorkspaceHandoff, value: string) =>
  encryptWorkerHandoff(workerPublicKey, railwayWorkspaceTokenPurpose(address), value);

type RailwayWorkspaceReviewHandoff = {
  installationId: string; teamId: string; action: 'connect' | 'replace'; requestKey: string;
};

export function railwayWorkspaceReviewPurpose({ installationId, teamId, action, requestKey }: RailwayWorkspaceReviewHandoff) {
  return JSON.stringify(['platfolio-railway-workspace-token-review', installationId, teamId, action, requestKey]);
}

export const encryptRailwayWorkspaceTokenReview = (workerPublicKey: string, address: RailwayWorkspaceReviewHandoff, value: string) =>
  encryptWorkerHandoff(workerPublicKey, railwayWorkspaceReviewPurpose(address), value);

type RealmHandoff = { teamId: string; appId: string; environment: string; deploymentId: string; realm: string; requestKey: string };
export type ServiceRealmMail = { host: string; port: number; from: string; user: string; password: string; transport: 'tls' | 'starttls' };

export function realmManagerPurpose({ teamId, appId, environment, deploymentId, realm, requestKey }: RealmHandoff) {
  return JSON.stringify(['platfolio-realm-manager', teamId, appId, environment, deploymentId, realm, requestKey]);
}

export const encryptRealmManager = (workerPublicKey: string, address: RealmHandoff, credential: { clientId: string; clientSecret: string }) =>
  encryptWorkerHandoff(workerPublicKey, realmManagerPurpose(address), JSON.stringify(credential));

export const realmMailPurpose = (address: RealmHandoff) => 'platfolio-realm-mail:' + realmManagerPurpose(address);

export const encryptRealmMail = (workerPublicKey: string, address: RealmHandoff, mail: ServiceRealmMail) =>
  encryptWorkerHandoff(workerPublicKey, realmMailPurpose(address), JSON.stringify(mail));

export const encryptAppRecovery = (workerPublicKey: string, address: Parameters<typeof appRecoveryPurpose>[0],
  credential: { clientId: string; clientSecret: string }) =>
  encryptWorkerHandoff(workerPublicKey, appRecoveryPurpose(address), JSON.stringify(credential));
