import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { ServiceDraft, ServiceEnvironment } from '../../contracts/src/service-drafts.ts';

type ServiceInput = components['schemas']['ServiceWrite'];
type Address = ServiceEnvironment & { personId: string };

export function serviceContract({ id, input, publication, retirement }: ServiceDraft): components['schemas']['ServiceContract'] {
  const { name, version, capability, audience, availability } = input;
  return { id, name, version, capability, audience, availability, publicationState: retirement?.retiredAt ? 'retired' : publication ? 'published' : 'draft',
    ...(publication?.releaseId ? { releaseId: publication.releaseId } : {}) };
}

export function serviceDrafts(store: Store['serviceDrafts']) {
  return {
    async list(address: Address, limit: number, cursor?: string) {
      const drafts = await store.list(address);
      if (!drafts) return { status: 404 } as const;
      const { installationId, teamId, appId, environment, personId } = address;
      const ordered = drafts.sort((a, b) => a.id.localeCompare(b.id));
      const page = paginateById(ordered, limit, cursor, ['service-drafts', installationId, teamId, appId, environment, personId]);
      return { status: 200, body: { ...page, items: page.items.map(serviceContract) } } as const;
    },
    async save(address: Address, input: ServiceInput, key: string) {
      const { name, version, capability, audience, availability, allowedHubTeamIds, publicDescription } = input;
      if (![name, version, capability].every((value) => value.trim())) {
        return { status: 422, reason: 'Enter a service name, contract version, and capability.' } as const;
      }
      if (audience === 'allowed_teams' && !allowedHubTeamIds?.length || audience !== 'allowed_teams' && allowedHubTeamIds?.length) {
        return { status: 422, reason: 'Choose eligible hub teams for a selected-team audience.' } as const;
      }
      const requestKey = 'sha256:' + createHash('sha256').update(key).digest('hex');
      const result = await store.save({ ...address, requestKey, id: randomUUID(), input: {
        name: name.trim(), version: version.trim(), capability: capability.trim(), audience, availability,
        ...(allowedHubTeamIds?.length ? { allowedHubTeamIds: [...new Set(allowedHubTeamIds)].sort() } : {}),
        ...(publicDescription?.trim() ? { publicDescription: publicDescription.trim() } : {}),
      } });
      if (result.status === 'saved') return { status: 201, body: serviceContract(result.draft) } as const;
      if (result.status === 'hidden') return { status: 404 } as const;
      if (result.status === 'forbidden') return { status: 403, reason: 'A team owner must save service drafts.' } as const;
      return { status: 409, reason: 'These draft details differ from the original request.' } as const;
    },
  };
}
