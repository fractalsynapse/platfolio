import { StarterBrandChangeSchema } from '../../../../packages/contracts/src/starter-brand.ts';
import { setupUnavailable as replyError } from '../commands.ts';
import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime, SpokeHosting } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime & SpokeHosting,
  'privateRun' | 'bao' | 'oauth' | 'project' | 'launch' | 'selectedRelease' | 'sourceHosting' | 'marketplace'>;

export function registerWorkspace(on: RegisterCommand, dependencies: Dependencies) {
  const { privateRun, bao, oauth, project, launch, selectedRelease, sourceHosting, marketplace } = dependencies;
  let changingDomain = false;
  on('template-report', async (command, reply) => {
    reply(200, privateRun(command.body.template).read());
  });
  on(['redeploy', 'template-redeploy'], async (command, reply) => {
    if (await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
    const extra = command.action === 'template-redeploy';
    if (extra ? project : changingDomain) { reply(409, null); return; }
    const runner = extra ? privateRun(command.body.template) : launch;
    const current = runner.read();
    if (current.projectId !== command.body.projectId || current.deploymentId !== command.body.deploymentId ||
        !['ready', 'running'].includes(current.state)) { reply(409, null); return; }
    reply(200, runner.redeploy());
  });
  on(['template-start', 'template-restore', 'template-remove'], async (command, reply) => {
    if (project || await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
    const runner = privateRun(command.body.template);
    if (command.action === 'template-remove') { reply(200, runner.remove(command.body.data)); return; }
    const current = runner.read();
    if (command.action === 'template-restore') {
      if (current.state !== 'kept' || !current.projectId) { reply(400, null); return; }
      reply(200, runner.startWithRelease());
      return;
    }
    const pin = await selectedRelease(runner, command.body.release);
    if (pin === null || (pin && !runner.needsRelease() && runner.read().revision !== pin.revision)) { reply(409, null); return; }
    let bootstrap: string | undefined;
    if (command.body.template === 'shared-identity' && current.state !== 'kept') {
      bootstrap = command.body.bootstrap && bao.openEnvelope(command.body.bootstrap);
      if (!bootstrap || !/^[A-Za-z0-9_-]{32,64}$/.test(bootstrap)) { reply(400, null); return; }
    }
    reply(200, runner.startWithRelease(pin, bootstrap));
  });
  on('report', async (_command, reply) => {
    reply(200, await launch.read());
  });
  on('brand-read', async (command, reply) => {
    const current = await launch.read();
    if (current.projectId !== command.body.projectId || current.deploymentId !== command.body.deploymentId || !current.origin ||
        !['running', 'ready', 'failed'].includes(current.state)) { reply(200, { outcome: 'conflict' }); return; }
    const value = await sourceHosting.publicLabel(current.origin);
    const latest = await launch.read();
    if (latest.deploymentId !== command.body.deploymentId || latest.origin !== current.origin ||
        !['running', 'ready', 'failed'].includes(latest.state)) { reply(200, { outcome: 'conflict' }); return; }
    reply(200, { outcome: 'read', configuration: { value, state: latest.state === 'running' ? 'deploying' : latest.state } });
  });
  on('brand-apply', async (command, reply) => {
    const input = StarterBrandChangeSchema.safeParse({ value: command.body.value });
    if (!input.success) { reply(400, null); return; }
    if (await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
    const current = await launch.read();
    if (changingDomain || current.state !== 'ready' || !current.origin || !current.projectId || !current.deploymentId ||
        current.projectId !== command.body.projectId || current.deploymentId !== command.body.deploymentId) {
      reply(200, { outcome: 'conflict' });
      return;
    }
    launch.changeBrand(input.data.value);
    reply(200, { outcome: 'requested' });
  });
  on(['domains-list', 'domain-attach', 'domain-detach'], async (command, reply) => {
    const current = await launch.read();
    if (current.state !== 'ready' || !current.projectId || !current.deploymentId || current.projectId !== command.body.projectId ||
        current.deploymentId !== command.body.deploymentId) { reply(200, { outcome: 'conflict' }); return; }
    const action = command.action === 'domains-list' ? 'list' : command.action === 'domain-attach' ? 'attach' : 'detach';
    if (changingDomain) { reply(200, { outcome: 'conflict' }); return; }
    if (action !== 'list') changingDomain = true;
    try {
      if (await bao.status() !== 'ready') { reply(503, replyError); return; }
      const result = await sourceHosting.domains(current.projectId, current.deploymentId, action, command.action === 'domains-list' ? undefined : command.body.hostname);
      reply(200, result);
    } finally { if (action !== 'list') changingDomain = false; }
  });
  on(['start', 'remove'], async (command, reply) => {
    if (await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
    if (changingDomain) { reply(409, null); return; }
    if (command.action === 'start') {
      const pin = await selectedRelease(launch, command.body?.release);
      if (pin === null || (launch.needsRelease() && !await marketplace.canLaunchStarter()) ||
          (pin && !launch.needsRelease() && launch.read().revision !== pin.revision)) {
        reply(409, null);
        return;
      }
      reply(200, launch.startWithRelease(pin));
    }
    else if (command.body.data === 'keep' || !project) reply(200, await launch.remove(command.body.data));
    else reply(400, null);
  });
}
