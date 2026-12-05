import { installationMail } from '@platfolio/accounts/mail';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bindProtectedOperation } from './protected-operation.ts';
import { setupDigest, type setupOperations } from './setup-operations.ts';

export function bindSetupMail(contract: ProductContract, context: KernelContext, config: BootConfig, operations: ReturnType<typeof setupOperations>,
  fetcher: typeof fetch, invalidateSetup: () => void) {
  const { issuer, jwksUri } = config;
  const backchannel = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(issuer).hostname) && jwksUri
    ? new URL(jwksUri).origin : undefined;
  const relay = installationMail({ issuer, ...(backchannel ? { backchannel } : {}), fetcher });
  const get = bindProtectedOperation(contract, context, 'getMail', async ({ operator }) => {
    if (operator.claims.issuer !== issuer) return { status: 403 };
    const result = await relay.read(operator.credential);
    return result.status === 200 ? { ...result, etag: '"' + setupDigest(result.body) + '"' } : result;
  });

  const put = bindProtectedOperation(contract, context, 'verifyMail', async ({ operator, body, headers }) => {
    if (operator.claims.issuer !== issuer) return { status: 403 };
    const current = await relay.read(operator.credential);
    if (current.status !== 200) return current;
    const input = body as components['schemas']['MailWrite'];
    return operations.submit(operator.person.id, 'verify_mail', headers.get('Idempotency-Key')!,
      [input.host, input.port, input.username, input.from, input.transport], async () => {
        try { return await relay.verify(operator.credential, input); } finally { invalidateSetup(); }
      });
  });

  return [get, put];
}
