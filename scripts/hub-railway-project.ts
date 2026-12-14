import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { HttpRailwayTransport } from '../packages/contracts/src/railway-transport.ts';
import { bootstrapHubProject } from '../packages/workspaces/src/railway-hub-target.ts';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      process.env.GITHUB_REF !== 'refs/heads/staging') throw new Error('Bootstrap the Railway hub through a manual CI run on staging');
  const { RAILWAY_TOKEN: token, RAILWAY_WORKSPACE_ID: workspaceId } = process.env;
  if (!workspaceId || !token) throw new Error('Configure the Railway workspace and its CI grant');
  const topology = await bootstrapHubProject({ transport: new HttpRailwayTransport(), credential: { kind: 'workspace', token } }, workspaceId);
  const lines = ['## Railway hub target', '', `- Project: \`${topology.projectId}\``,
    `- Staging environment: \`${topology.stagingId}\``, `- Production environment: \`${topology.productionId}\``, ''];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
  else console.log(lines.join('\n'));
}
