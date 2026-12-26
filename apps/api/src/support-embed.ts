import { isDeepStrictEqual } from 'node:util';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { supportHostOrigins } from '../../control-plane/src/support-handoffs.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

export function bindSupportEmbed(contract: ProductContract, context: KernelContext, config: SupportConfig | undefined) {
  if (config?.role !== 'private') return { reads: [], writes: [] };
  const { store } = context;
  async function owner(personId: string, path: Groups['path']) {
    if (path.projectId !== config!.id) return false;
    const teamId = String(path.teamId);
    const [team, member] = await Promise.all([store.getTeam(teamId), store.getTeamMember(teamId, personId)]);
    return team.ok && team.value.name === config!.team && member.ok && member.value.role === 'owner';
  }
  async function result() {
    const current = await supportHostOrigins(context, config!);
    return {
      projectId: config!.id, embedUrl: new URL('/embed/support/' + encodeURIComponent(config!.id) + '/submit', config!.intakeOrigin).href,
      allowedOrigins: current.origins, approvedOrigins: [...new Set(config!.allowedOrigins)].sort(),
      requiredOrigins: [...new Set([config!.intakeOrigin, config!.hubOrigin])], registrationRequired: true, revision: current.revision,
    };
  }
  const read = bindOperatorReader(contract, context, 'getEmbed', async (personId, { path }) =>
    await owner(personId, path) ? { status: 200, body: await result() } : { status: 404 });
  const save = bindProtectedOperation(contract, context, 'configureEmbed', async ({ operator, path, body }) => {
    if (!await owner(operator.person.id, path)) return { status: 404 };
    const input = body as components['schemas']['EmbedSettings'];
    if (input.allowedOrigins.some(origin => !config.allowedOrigins.includes(origin))) {
      return { status: 422, reason: 'Choose origins approved in this installation’s feedback configuration.' };
    }
    const current = await supportHostOrigins(context, config);
    const origins = [...new Set([...input.allowedOrigins, config.intakeOrigin, config.hubOrigin])].sort();
    if (isDeepStrictEqual(origins, current.origins)) return { status: 200, body: await result() };
    if (input.revision !== current.revision || !await store.saveSupportEmbedOrigins(config.id, current.revision, origins)) {
      return { status: 409, reason: 'Reload the current feedback origins before changing them.' };
    }
    return { status: 200, body: await result() };
  });
  return { reads: [read], writes: [save] };
}
