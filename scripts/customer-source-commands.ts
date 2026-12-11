import type { CustomerHostingCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import type { Registry } from '../apps/control-plane/src/artifact-transfer.ts';
import type { customerGithubConnection } from './customer-github-connection.ts';
import { checkPublicSourceImage, resolveSourceImage, retainSourceImage } from './customer-source-images.ts';

type Action =
  | 'github-repository-tags'
  | 'github-compose-source'
  | 'github-compose-files'
  | 'github-public-tag'
  | 'github-release-image'
  | 'registry-check-public-image'
  | 'registry-resolve-source-image'
  | 'registry-collect-source-image';
type SourceCommand = Extract<CustomerHostingCommand, { action: Action }>;

export function customerSourceCommands(github: ReturnType<typeof customerGithubConnection>, team: string,
  upstream: Parameters<typeof resolveSourceImage>[1], backend: Registry | undefined, gateway: URL | undefined) {
  return async (command: SourceCommand, reply: (status: number, body: unknown) => void) => {
    switch (command.action) {
      case 'github-repository-tags': {
        const tags = await github.listTags(command.body);
        reply(tags ? 200 : 404, tags ?? null);
        return;
      }
      case 'github-compose-source': {
        const source = await github.readCompose(command.body);
        reply(source ? 200 : 422, source ?? null);
        return;
      }
      case 'github-compose-files': {
        const files = await github.listComposeFiles(command.body);
        reply(files === 'changed' ? 409 : files ? 200 : 404, files ?? null);
        return;
      }
      case 'github-public-tag': {
        const href = await github.publicTag(command.body).catch(() => undefined);
        reply(href ? 200 : 422, href ? { href } : null);
        return;
      }
      case 'github-release-image': {
        const { source, service, singleBuild } = command.body;
        const found = 'commit' in source && source.tag
          ? await github.releaseImage({ repository: source.repository, commit: source.commit, tag: source.tag }, service, singleBuild)
          : undefined;
        reply(found ? 200 : 422, found ?? null);
        return;
      }
      case 'registry-check-public-image': {
        const eligible = await checkPublicSourceImage(command.body.image).catch(() => false);
        reply(eligible ? 200 : 422, eligible);
        return;
      }
      case 'registry-resolve-source-image': {
        const image = await resolveSourceImage(command.body.image, upstream).catch(() => undefined);
        reply(image ? 200 : 422, image ? { image } : null);
        return;
      }
      case 'registry-collect-source-image': {
        const { app, service, image } = command.body;
        const retained = backend && gateway && await retainSourceImage(team, app, service, image,
          backend, gateway, upstream).catch(() => undefined);
        reply(retained ? 200 : 422, retained ?? null);
        return;
      }
    }
  };
}
