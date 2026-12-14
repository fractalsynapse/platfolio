import { admittedSpokePackage } from '@platfolio/workspaces/spoke-packages';
import { customerInstallationNames, installationWorkerReadiness, spokeRegistryPort } from '../../../../packages/contracts/src/customer-installation-services.ts';
import { SpokePackageAdmission } from '../../../../packages/contracts/src/spoke-package-catalog.ts';
import { railwayTemplateDigest } from '../../../../packages/contracts/src/railway-template.ts';
import { digestJson } from '../../../../packages/kernel/src/plugin-loader.ts';

export function customSpokePackageFixture(minor: number) {
  const releaseTag = '1.' + String(minor) + '.0';
  const sourceCommit = String(minor).repeat(40);
  const profileDigest = digestJson({ releaseTag });
  const installer = { services: Object.fromEntries(Object.entries(customerInstallationNames('staging')).map(([role, name]) => [name, {
    name,
    source: { image: (role === 'registry' ? 'registry:3' : 'ghcr.io/platfolio-fixtures/' + role + ':sha-' + sourceCommit) + '@' + digestJson(role) },
    ...(role === 'api' ? { variables: { PLATFOLIO_RELEASE_TAG: { defaultValue: releaseTag }, PLATFOLIO_DEPLOY_PROFILE: { defaultValue: 'spoke' } } } : {}),
    ...(['api', 'site', 'identity'].includes(role) ? { networking: { serviceDomains: {} } } : {}),
    ...(role === 'worker' ? { networking: { serviceDomains: { '<hasDomain>': { port: spokeRegistryPort } } },
      deploy: { healthcheckPath: installationWorkerReadiness } } : {}),
  }])) };
  const artifact = { schemaVersion: 1, sourceCommit, releaseTag, profileDigest, plugins: [{ id: 'fixture-observer', version: releaseTag }],
    recipeDigest: 'sha256:' + railwayTemplateDigest(installer), installer };
  const admission = SpokePackageAdmission.parse({ artifact, artifactDigest: digestJson(artifact),
    repository: 'platfolio-fixtures/platfolio', signerWorkflow: 'platfolio-fixtures/platfolio/.github/workflows/release.yml',
    displayName: 'Workspace observer' });
  return { admission, ...admittedSpokePackage(admission) };
}
