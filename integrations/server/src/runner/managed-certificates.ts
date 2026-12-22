import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, crypto } from 'acme-client';
import type { RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { atomicFile } from './config.ts';

export type CertificateMaterial = { certificate: string; key: string };
type Target = Pick<Model['ServerRunnerProfileTarget'], 'workspaceDomain' | 'tls' | 'acmeAuthority' | 'challengeOwner'>;
type DnsCommand = { action: 'present'; challengeValue: string } | { action: 'read' | 'remove'; proofId: string };
export type ManagedCertificateDns = (command: DnsCommand) => Promise<Model['ServerRunnerDnsChallengeReceipt']>;
const renewBefore = 30 * 86400_000;

function check(material: CertificateMaterial, suffix: string, now: number) {
  const leaf = new X509Certificate(material.certificate);
  if (!leaf.checkHost('platfolio-check.' + suffix, { subject: 'never' }) ||
      !leaf.checkPrivateKey(createPrivateKey(material.key)) ||
      Date.parse(leaf.validFrom) > now || Date.parse(leaf.validTo) <= now) throw new Error('The wildcard certificate or key is invalid');
  return leaf;
}

async function optional(file: string) {
  try { return await readFile(file, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}

/** Reuse only certificate material that previously passed listener verification. */
export async function retainedRunnerCertificate(directory: string, domain: string, now = Date.now()) {
  const current = await optional(join(directory, 'active-certificate.json'));
  if (!current) return;
  const material = JSON.parse(current) as CertificateMaterial;
  return { material, leaf: check(material, domain, now) };
}

export async function prepareRunnerCertificate(target: Target, directory: string, dns: ManagedCertificateDns, now = Date.now(), renewLeaf?: string) {
  if (target.tls.mode === 'existing_certificate') {
    const slot = /^[a-z][a-z0-9_-]{0,62}$/;
    if (!slot.test(target.tls.certificateSlot) || !slot.test(target.tls.keySlot)) throw new Error('Invalid certificate slot');
    const [certificate, key] = await Promise.all([target.tls.certificateSlot, target.tls.keySlot].map(name =>
      readFile(join('/etc/platfolio-server-runner/provided-tls', name), 'utf8')));
    const material = { certificate: certificate!, key: key! };
    check(material, target.workspaceDomain, now);
    return material;
  }
  if (!target.acmeAuthority || target.challengeOwner !== '_acme-challenge.' + target.workspaceDomain) {
    throw new Error('The runner needs a reviewed ACME authority and challenge hostname');
  }
  const current = await optional(join(directory, 'active-certificate.json'));
  let reviewedExpiration: number | undefined;
  if (current) {
    const existing = JSON.parse(current) as CertificateMaterial;
    try {
      const certificate = check(existing, target.workspaceDomain, now);
      const expires = Date.parse(certificate.validTo);
      const lifetime = expires - Date.parse(certificate.validFrom);
      const digest = 'sha256:' + certificate.fingerprint256.replaceAll(':', '').toLowerCase();
      if (digest === renewLeaf) reviewedExpiration = expires;
      else if (expires - now > Math.min(renewBefore, lifetime / 3)) return existing;
    } catch { /* An expired certificate must not block recovery. */ }
  }
  const accountPath = join(directory, 'acme-account.pem');
  const retainedAccount = await optional(accountPath);
  let account = retainedAccount;
  if (!account) {
    account = (await crypto.createPrivateEcdsaKey()).toString();
    await atomicFile(accountPath, account);
  }
  const [key, csr] = await crypto.createCsr({ altNames: ['*.' + target.workspaceDomain] });
  const client = new Client({ directoryUrl: target.acmeAuthority.directory, accountKey: account,
    backoffAttempts: 8, backoffMin: 1000, backoffMax: 10_000 });
  if (await client.getTermsOfServiceUrl() !== target.acmeAuthority.agreement) {
    throw new Error('Review the certificate authority agreement again');
  }
  if (retainedAccount) {
    // Resolve the existing account by its retained key. Auto mode otherwise registers again,
    // then sends an unnecessary account update that strict ACME authorities reject.
    try {
      await client.createAccount({ onlyReturnExisting: true });
    } catch (error) {
      if (current) throw error;
      // A saved key can predate interrupted registration. Auto can complete the first order.
    }
  }
  const proofs = new Map<string, string>();
  let certificate: string;
  try {
    certificate = await client.auto({
      csr, termsOfServiceAgreed: true, challengePriority: ['dns-01'], skipChallengeVerification: true,
      async challengeCreateFn(authz, challenge, value) {
        if (challenge.type !== 'dns-01' || authz.identifier.value !== target.workspaceDomain ||
            !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error('The ACME challenge is outside the approved scope');
        const result = await dns({ action: 'present', challengeValue: value });
        proofs.set(value, result.proofId);
        for (let attempt = 0; attempt < 24; attempt++) {
          if ((await dns({ action: 'read', proofId: result.proofId })).state === 'observed') return;
          await delay(5000);
        }
        throw new Error('The DNS-01 challenge has not propagated');
      },
      async challengeRemoveFn(_authz, _challenge, value) {
        const proof = proofs.get(value);
        if (!proof) return;
        await dns({ action: 'remove', proofId: proof });
        proofs.delete(value);
      },
    });
  } finally {
    await Promise.allSettled([...proofs.values()].map(proofId => dns({ action: 'remove', proofId })));
  }
  const candidate = { certificate, key: key.toString() };
  const verified = check(candidate, target.workspaceDomain, Date.now());
  if (reviewedExpiration !== undefined && Date.parse(verified.validTo) <= reviewedExpiration) {
    throw new Error('The renewal candidate does not extend the reviewed certificate');
  }
  return candidate;
}

export async function activateRunnerCertificate(directory: string, material: CertificateMaterial, verifyListener: (certificate: X509Certificate) => Promise<boolean>) {
  if (!await verifyListener(new X509Certificate(material.certificate))) return false;
  await atomicFile(join(directory, 'active-certificate.json'), JSON.stringify(material));
  return true;
}
