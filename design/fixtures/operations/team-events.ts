import {observeUpdatedOwner} from './launch.ts';
import type {World} from '../entities/world.ts';

export const teamEvents={
  'first-session':['dashboard-first-sign-in-6b2cc83d','newcomer'],
  'invite-recalled':['dashboard-invitations-unavailable-9c4bad33','unavailable'],
  'invite-withdrawn':['dashboard-invitations-empty-7b89d768','empty'],
  'invite-expired':['dashboard-invitations-expired-7e30c52a','expired'],
  'ownership-transferred':['dashboard-teams-fractalsynapse-members-member-1be8e999','member'],
  'sandbox-owner':['dashboard-teams-fractalsynapse-spokes-studio-sandbox-updated-8ddda053','launch-current'],
  'sandbox-railway':['dashboard-teams-fractalsynapse-spokes-studio-sandbox-debb94b6','launch-ready'],
  'sandbox-runner':['dashboard-teams-fractalsynapse-spokes-new-server-runner-verified-bba8d622','launch-ready'],
  'sandbox-running':['dashboard-teams-fractalsynapse-spokes-studio-sandbox-active-b55828e4','active'],
  'invited-again':['dashboard-invitations-4727bc95','invited'],
} as const;
export type TeamEvent=keyof typeof teamEvents;

// Replace an outstanding invitation before the browser reads the dashboard.
// The replacement is withdrawn only after both links have rendered.
export function reissueInvitation(w:World) {
  const index=w.invitations.findIndex(i=>i.id==='welcome');
  const original=w.invitations[index];
  if (w.installation.role!=='hub' || w.scenario!=='invited' || !original ||
      original.status!=='pending' || original.teamId!=='fractalsynapse' ||
      original.address!==w.session.verifiedPrimaryEmail || w.teams.some(t=>t.id===original.teamId) ||
      w.invitations.some(i=>i.id==='missing')) return false;
  w.invitations.splice(index,1,{...original,id:'missing'});
  return true;
}

export function observeTeam(w:World,event:TeamEvent) {
  const team=w.teams.find(t=>t.id==='fractalsynapse');
  if (w.installation.role!=='hub') return false;
  if (event==='sandbox-owner') return observeUpdatedOwner(w);
  if (event==='first-session') {
    if (w.scenario!=='empty' || w.session.subjectId!=='adrian' || !w.teams.length || w.invitations.length) return false;
    // The identity provider established a first session in a second tab.
    // Keep the installation's directory and existing team rosters intact.
    w.session.subjectId='newcomer';
    w.teams.length=0;
    w.notifications.length=0;
    return true;
  }
  if (event==='invite-recalled') {
    const index=w.invitations.findIndex(i=>i.id==='missing');
    const replacement=w.invitations[index];
    if (w.scenario!=='invited' || team || replacement?.teamId!=='fractalsynapse' ||
        replacement.status!=='pending' || replacement.address!==w.session.verifiedPrimaryEmail) return false;
    w.invitations.splice(index,1);
    return true;
  }
  if (event==='invited-again') {
    // Another owner ends the old membership and invites this verified
    // address back. Preserve the independent Open Tools invitation.
    const roster=w.members.get('fractalsynapse');
    const self=roster?.find(m=>m.id===w.session.subjectId);
    const email=w.session.verifiedPrimaryEmail;
    if (w.scenario!=='member' || team?.role!=='member' || !roster || self?.role!=='member' ||
        !roster.some(m=>m.id!==w.session.subjectId && m.role==='owner') || !email ||
        w.invitations.length!==1 || w.invitations[0]?.teamId!=='open-tools') return false;
    w.teams.splice(w.teams.indexOf(team),1);
    roster.splice(roster.indexOf(self),1);
    w.invitations.unshift({id:'rejoin',teamId:team.id,teamDisplayName:team.displayName,
      address:email,role:'member',status:'pending',delivery:'sent'});
    return true;
  }
  if (event==='invite-expired') {
    const invitation=w.invitations.find(i=>i.id==='welcome');
    if (w.scenario!=='invited' || team || invitation?.teamId!=='fractalsynapse' ||
        invitation.status!=='pending' || invitation.address!==w.session.verifiedPrimaryEmail) return false;
    invitation.status='expired';
    return true;
  }
  if (w.scenario!=='hub' || team?.role!=='owner') return false;
  if (event==='invite-withdrawn') {
    const invite=w.invitations.find(i=>i.id==='welcome');
    if (!invite || invite.address!==w.session.verifiedPrimaryEmail || invite.status!=='pending' ||
        invite.teamId!=='open-tools' || w.teams.some(t=>t.id===invite.teamId)) return false;
    w.invitations.splice(w.invitations.indexOf(invite),1);
    return true;
  }
  if (event==='ownership-transferred') {
    const members=w.members.get(team.id);
    const owner=members?.find(m=>m.id===w.session.subjectId);
    const successor=members?.find(m=>m.id==='sam');
    if (owner?.role!=='owner' || successor?.role!=='member') return false;
    successor.role='owner';
    owner.role=team.role='member';
    return true;
  }
  const workspace=w.spokes.find(s=>s.id==='studio-sandbox');
  if (!workspace || workspace.state!=='failed' || workspace.site || workspace.packageReleaseId!=='studio-release')
    return false;
  if (event==='sandbox-railway' || event==='sandbox-runner') {
    if (workspace.marketplaceState==='connected') return false;
    if (event==='sandbox-railway') {
      const connection=w.access.byTeam.get(team.id)?.find(c=>c.id==='railway');
      if (connection?.teamId!==team.id || connection.status!=='verified' ||
          connection.evidence?.result!=='verified' || connection.evidence.freshness!=='current' ||
          !connection.allowedResources?.includes('Internal Platfolio') ||
          !connection.usedBy?.some(s=>s.teamId===team.id && s.installationId===w.installation.id && s.spokeId===workspace.id)) return false;
    } else {
      const runner=w.fleet.runners.find(r=>r.id==='studio-node-01');
      if (runner?.scope.teamId!==team.id || runner.scope.hubId!==w.installation.id ||
          runner.state!=='ready' || !runner.canLaunch || !runner.lastHeartbeatAt ||
          runner.host.workspaceDomain!=='studio.example' || runner.workspaceCount!==0 ||
          !runner.preflight || Object.values(runner.preflight).some(status=>status!=='passed')) return false;
      const fleet=w.fleet.inventory;
      const servers=fleet.servers.filter(s=>s.id===runner.id);
      const [server]=servers;
      if (fleet.mode!=='owner' || servers.length!==1 || server?.state!=='ready' || server.firstBlocker ||
          server.hostname!==runner.host.hostname || server.bindingRevision!==runner.bindingRevision) return false;
      runner.workspaceCount++;
    }
    workspace.site='https://sandbox.studio.example';
    workspace.marketplaceState='connected';
  } else if (event!=='sandbox-running') return false;
  workspace.state='succeeded';
  return true;
}
