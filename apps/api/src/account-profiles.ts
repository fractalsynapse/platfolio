import { accountProfiles } from '@platfolio/accounts';
import { normalizeAvatar } from '@platfolio/accounts/image';
import { avatarInputType, avatarLimit, readBoundedBody } from '@platfolio/api-contract/avatars';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';

async function readAvatar(request: Request) {
  const media = avatarInputType(request.headers.get('Content-Type'));
  if (!media) return null;
  const bytes = await readBoundedBody(request.body, avatarLimit);
  return bytes ? { media, bytes } : null;
}

export function accountProfileRoutes(contract: ProductContract, context: KernelContext, siteOrigin: string) {
  const profiles = accountProfiles(context.store, siteOrigin);
  const owner = ({ operator }: OperatorInput) => ({ person: operator.person,
    ...(operator.claims.handleHint ? { handleHint: operator.claims.handleHint } : {}) });
  return [
    bindProtectedOperation(contract, context, 'getProfile', (request) => profiles.read(owner(request))),
    bindProtectedOperation(contract, context, 'updateProfile', (request) =>
      profiles.write(owner(request), request.body as components['schemas']['AccountProfile'],
        request.headers.get('If-Match')!, request.headers.get('Idempotency-Key')!)),
    bindProtectedOperation(contract, context, 'uploadAvatar', async (request) => {
      const { media, bytes } = request.body as NonNullable<Awaited<ReturnType<typeof readAvatar>>>;
      const image = await normalizeAvatar(bytes, media);
      return image ? profiles.upload(owner(request), image, request.headers.get('Idempotency-Key')!) :
        { status: 422, reason: 'Choose a PNG, JPEG, or WebP image under 1 MB and up to 16 megapixels' };
    }, readAvatar),
  ];
}
