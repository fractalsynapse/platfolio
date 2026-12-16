import type { CustomerHostingCommand } from '../../../contracts/src/customer-hosting-commands.ts';
import type { Registry } from '../artifacts/artifact-transfer.ts';
import type { customerGithubConnection } from './customer-github-connection.ts';
import { checkPublicSourceImage, resolveSourceImage, retainSourceImage } from '../artifacts/customer-source-images.ts';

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
  upstream: Parameters<typeof resolveSourceImage>[1], backend: Registry | undefined, gateway: URL | undefined,
  anonymousPull?: Parameters<typeof resolveSourceImage>[2]) {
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
        const source = await github.publicTag(command.body).catch(() => undefined);
        reply(source ? 200 : 422, source ?? null);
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
        const eligible = await checkPublicSourceImage(command.body.image, anonymousPull).catch(() => false);
        reply(eligible ? 200 : 422, eligible);
        return;
      }
      case 'registry-resolve-source-image': {
        const image = await resolveSourceImage(command.body.image, upstream, anonymousPull).catch(() => undefined);
        reply(image ? 200 : 422, image ? { image } : null);
        return;
      }
      case 'registry-collect-source-image': {
        const { app, service, image } = command.body;
        const retained = backend && gateway && await retainSourceImage(team, app, service, image,
          backend, gateway, upstream, anonymousPull).catch(() => undefined);
        reply(retained ? 200 : 422, retained ?? null);
        return;
      }
    }
  };
}
