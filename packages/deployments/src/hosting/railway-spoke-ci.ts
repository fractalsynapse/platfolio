import { CONTRACT_VERSION } from '../../../contracts/src/infra.ts';
import type { InstallationDeploymentProviderFactory } from '../../../contracts/src/installation-deployment.ts';
import { workspaceRailwayHostnames } from '../../../contracts/src/railway-installation-addresses.ts';
import { inspectRailwayInstaller, railwayInstallationAccess } from '../../../contracts/src/railway-installation.ts';
import { listRailwayProjects } from '../../../contracts/src/railway-project.ts';
import { readRailwayTemplate } from '../../../contracts/src/railway-template.ts';
import { HttpRailwayTransport } from '../../../contracts/src/railway-transport.ts';
import { managedInstallerDatabase, renderRailwayInstaller } from './railway-installer.ts';

type Target = {
  workspaceId: string;
  name: string;
  team: string;
  environment: 'staging' | 'production';
  candidateFile: string;
  revision: string;
  releaseTag: string | null;
  marketplace?: { api: string; site: string; registry: string } | undefined;
  token: string;
  templateCode: string;
};

export async function railwaySpokeCiProvider(input: Target) {
  const { team, name, workspaceId, environment, marketplace, releaseTag, token, templateCode } = input;
  if (!workspaceRailwayHostnames(team, name, environment)) {
    throw new Error('Choose shorter team and project slugs for the generated Railway addresses.');
  }
  const transport = new HttpRailwayTransport();
  const access = { transport, credential: { kind: 'workspace' as const, token } };
  const [database, template] = await Promise.all([managedInstallerDatabase(access), readRailwayTemplate(access, templateCode)]);
  if (!template.id) throw new Error('Railway did not verify the installation template.');
  const { serializedConfig, configDigest } = await renderRailwayInstaller(input.candidateFile, marketplace?.api, database, 'staging',
    undefined, marketplace?.registry, undefined,
    { useEnvironmentIdentity: environment === 'staging', ...(releaseTag ? { releaseTag } : {}), ...(marketplace ?
      { pairing: { site: marketplace.site, workspaceName: name } } : {}) });
  const config = { revision: input.revision, templateDigest: configDigest, installer: serializedConfig,
    templateCode, templateId: template.id, clientId: '', callback: '' };
  const images = inspectRailwayInstaller(config);
  if (!images) throw new Error('Could not verify the pinned spoke images.');
  const mounts = Object.values(serializedConfig.services).flatMap(({ name: service, volumeMounts }) =>
    Object.values((volumeMounts ?? {}) as Record<string, { mountPath: string }>).map(({ mountPath }) => ({ service: String(service), path: mountPath })));
  const id = 'railway';
  const plugin: InstallationDeploymentProviderFactory = (reconciler) => {
    const bind = railwayInstallationAccess(config, fetch, transport, undefined, reconciler);
    return { id, contract: CONTRACT_VERSION, bindWorkspace: (credential, scope) => bind(credential, undefined, scope) };
  };
  return {
    id, plugin,
    placement: { recipeDigest: configDigest, templateId: template.id, images, mounts },
    async verifyProjectAbsent() {
      if ((await listRailwayProjects(access, workspaceId)).some((project) => project.name === name)) {
        throw new Error('A project with this name already exists. Choose its original CI repository or a different name.');
      }
    },
  };
}
