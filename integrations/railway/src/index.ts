import { privateAppRestore } from '../../../packages/deployments/src/hosting/private-app-restore.ts';
import { railwaySpokeWorker } from '../../../packages/deployments/src/hosting/railway-spoke-worker.ts';
import { RailwayInfraProvider } from '../../../packages/contracts/src/railway-provider.ts';
import { railwayInstallationAccess, railwayInstallationProvider, replayRailwayInstaller } from '../../../packages/contracts/src/railway-installation.ts';
import { railwayBackupSchedules, railwayCheckpointBackup, railwayVolumeBackups, reconcileRailwayBackupSchedule } from '../../../packages/contracts/src/railway-backups.ts';
import { createRailwayServiceDomain } from '../../../packages/contracts/src/railway-service.ts';
import { railwayServiceDomains } from '../../../packages/contracts/src/railway-domains.ts';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/runtime-integration.ts';

export default defineRuntimeIntegration(() => ({
  hosting: {
    reviewedAppBuckets: 1,
    createSpoke: railwaySpokeWorker,
    provider: (...options: ConstructorParameters<typeof RailwayInfraProvider>) => new RailwayInfraProvider(...options),
    domains: railwayServiceDomains,
    attachDomain: createRailwayServiceDomain,
  },
  installation: { authorize: railwayInstallationProvider, bind: railwayInstallationAccess, selectPinnedInstaller: replayRailwayInstaller,
    createSpoke: railwaySpokeWorker },
  'volume-backup': {
    createSpoke: railwaySpokeWorker,
    list: railwayVolumeBackups, schedules: railwayBackupSchedules,
    reconcileSchedule: reconcileRailwayBackupSchedule, checkpoint: railwayCheckpointBackup, restore: privateAppRestore,
  },
}));
