import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Store } from './persistence.ts';

export const ServiceDraftInputSchema = z.strictObject({
  name: z.string().min(1).max(120),
  version: z.string().min(1).max(64),
  capability: z.string().min(1).max(120),
  audience: z.enum(['workspace', 'allowed_teams', 'public']),
  availability: z.enum(['deploy_release', 'connect_running', 'independent']),
  allowedHubTeamIds: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/).array().max(100).optional(),
  publicDescription: z.string().min(1).max(2000).optional(),
});
type ServiceDraftInput = z.infer<typeof ServiceDraftInputSchema>;
export type ServiceEnvironment = { installationId: string; teamId: string; appId: string; environment: string };
type Address = ServiceEnvironment & { personId: string };
export type ServiceDraft = ServiceEnvironment & { id: string; input: ServiceDraftInput };
export type ServiceDraftIntent = Address & { id: string; input: ServiceDraftInput; requestKey: string };
type SaveResult = { status: 'saved'; draft: ServiceDraft } | { status: 'hidden' | 'forbidden' | 'conflict' };

export interface ServiceDrafts {
  list(address: Address): Promise<ServiceDraft[] | undefined>;
  save(intent: ServiceDraftIntent): Promise<SaveResult>;
}

export function sameServiceEnvironment(left: ServiceEnvironment, right: ServiceEnvironment) {
  return left.installationId === right.installationId && left.teamId === right.teamId &&
    left.appId === right.appId && left.environment === right.environment;
}

export function replayServiceDraft(previous: ServiceDraft, intent: ServiceDraftIntent): SaveResult {
  if (!sameServiceEnvironment(previous, intent) || !isDeepStrictEqual(previous.input, intent.input)) return { status: 'conflict' };
  return { status: 'saved', draft: structuredClone(previous) };
}

export function memoryServiceDrafts(store: Pick<Store, 'getTeamMember' | 'listAppEnvironments'>): ServiceDrafts {
  const rows = new Map<string, ServiceDraft>();
  async function admission({ teamId, appId, environment, personId }: Address) {
    const result = await store.getTeamMember(teamId, personId);
    if (result.ok && (await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment)) return result.value.role;
  }
  return {
    async list(address) {
      if (await admission(address)) return structuredClone([...rows.values()].filter((row) => sameServiceEnvironment(address, row)));
    },
    async save(intent) {
      const role = await admission(intent);
      if (!role) return { status: 'hidden' };
      if (role !== 'owner') return { status: 'forbidden' };
      const { teamId, installationId, appId, environment, personId, id, input, requestKey } = intent;
      const key = JSON.stringify([installationId, teamId, personId, requestKey]);
      const previous = rows.get(key);
      if (previous) return replayServiceDraft(previous, intent);
      const draft = { id, teamId, installationId, appId, environment, input: ServiceDraftInputSchema.parse(input) };
      rows.set(key, structuredClone(draft));
      return { status: 'saved', draft: structuredClone(draft) };
    },
  };
}
