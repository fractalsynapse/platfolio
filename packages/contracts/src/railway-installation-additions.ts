import type { InstallationService } from './railway-installation-inventory.ts';
import type { RailwayInstallationScope, RailwayInstallationWriter } from './railway-installation-write.ts';
import type { RailwayAccess, RailwayTemplateConfig } from './railway-template.ts';

/** Add only explicitly reviewed private stateless services to an installed environment. */
export async function placeReviewedInstallationServices(input: {
  access: RailwayAccess;
  scope: RailwayInstallationScope;
  templateId: string;
  template: RailwayTemplateConfig;
  approved: ReadonlySet<string>;
  submitted: boolean;
  initial: readonly InstallationService[];
  checkpointAddition?: (() => Promise<void>) | undefined;
  beforeWrite?: (() => Promise<void>) | undefined;
  read: () => Promise<InstallationService[]>;
  write: RailwayInstallationWriter;
  sleep: (ms: number) => Promise<unknown>;
}) {
  const { access, scope, templateId, template, approved, submitted, initial, checkpointAddition, beforeWrite, read, write, sleep } = input;
  const entries = Object.entries(template.services ?? {}).filter(([, { name }]) => approved.has(String(name)));
  if (entries.length !== approved.size || entries.some(([, spec]) => spec.networking || spec.volumeMounts)) {
    throw new Error('Only private stateless services can be added to an installed workspace');
  }
  const retained = initial.filter(({ serviceName }) => !approved.has(serviceName));
  if (!submitted) {
    if (!checkpointAddition) throw new Error('A saved update checkpoint is required before adding services');
    if (retained.length !== initial.length) throw new Error('A reviewed addition already exists outside the saved operation');
    await write(access, scope, { kind: 'place', templateId, template: { services: Object.fromEntries(entries) },
      retained: retained.map(({ serviceName: name, serviceId: id }) => ({ name, id })) }, {
      checkpointBeforePlacement: checkpointAddition, ...(beforeWrite ? { beforeWrite } : {}), sleep,
    });
  }
  for (let attempt = 0; attempt < 84; attempt++) {
    if (attempt) await sleep(5000);
    const observed = await read();
    if (retained.some(({ serviceName, serviceId }) => !observed.some((row) => row.serviceName === serviceName && row.serviceId === serviceId))) {
      throw new Error('The provider changed a retained installation service');
    }
    if (entries.every(([, spec]) => {
      const expected = spec.source as { image?: string } | undefined;
      return typeof expected?.image === 'string' && observed.some(({ serviceName, source, activeDeployments }) =>
        serviceName === spec.name && source?.image === expected?.image &&
        activeDeployments.some(({ status }) => status === 'SUCCESS'));
    })) return observed;
  }
  throw new Error('The additional services are still unconfirmed. Resume the saved update to check provider state.');
}
