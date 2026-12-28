import type {World} from '../entities/world.ts';

type Step={title:string;status:string;detail:string;items:[string,string][];blocked:boolean;action:string;next:string;confirmation?:string};
const base='/dashboard/administration';
const recovery=base+'/recovery';
export function installationCheck(w:World,step:string):Step|undefined {
  const point=w.admin.points[0];
  const vault:[string,string][]=[['Secret storage','OpenBao'],['Recovery material','Owner recovery file'],['Worker access','Required before deployment']];
  const backup:[string,string][]=[['Storage','studio-recovery'],['Inventory','Encrypted, separate from the workspace'],
    ['Last verified',w.admin.backup.lastVerifiedAt??'Not checked']];
  const github:[string,string][]=[['Provider','GitHub'],['Installation',w.installation.name],['Fallback','Local account sign-in']];
  switch (step) {
    case 'binding':return {title:'Prepare workspace removal',status:'Required binding',blocked:true,detail:'Move the required identity binding before removing the workspace.',
      items:[['Application','Workbench'],['Environment','Staging'],['Required service','Shared Identity']],action:'Review application',next:'/dashboard/teams/product-engineering/apps/workbench'};
    case 'remove':return {title:'Prepare workspace removal',status:'Review required',blocked:true,detail:'Check the services that must continue running independently.',
      items:[['Hosted separately','Studio Web'],['External backup','studio-recovery'],['Shared Identity','One required consumer']],action:'Review blockers',next:'binding'};
    case 'sealed':case 'key':case 'material':case 'vault':case 'file':return {
      title:step==='file'?'Select owner recovery material':'Secret storage',status:step==='key'?'Auto-unseal key unavailable':'Sealed',blocked:true,
      detail:step==='material'?'Find the original seal material saved when this workspace was created.':'The worker cannot read secrets until the vault is unlocked.',
      items:vault,action:step==='file'?'Unlock and verify':'Use owner recovery file',next:step==='file'?'restored':'file',
      ...(step==='file'?{confirmation:'Use the simulated recovery file for this workspace.'}:{})};
    case 'restored':return {title:'Secret storage',status:'Ready',blocked:false,detail:'The vault is open. The worker verified its access.',
      items:[['Vault','OpenBao · Unsealed'],['Worker','Verified']],action:'Review backup policy',next:recovery};
    case 'independent':return {title:'Operate independently',status:'Local access available',blocked:false,detail:'Local sign-in and running applications remain available without the hub.',
      items:[['Local account','Available'],['Secret storage','Ready'],['Workbench','Existing release retained']],action:'Review sign-in',next:base+'?view=sign-in'};
    case 'github-hub':case 'github-spoke':case 'github-saved':return {title:'GitHub sign-in',status:step==='github-hub'?'Setup required':'Verified',blocked:step==='github-hub',
      detail:'Let people use GitHub to sign in to this installation. Existing local accounts remain available.',items:github,
      action:step==='github-hub'?'Verify provider':'Return to administration',next:step==='github-hub'?'github-saved':base};
    case 'offline':return {title:'Recover a private workspace',status:'Workspace unavailable',blocked:true,detail:'Open the recovery runner outside the affected installation.',
      items:[['Workspace',w.installation.name],['Recovery runner','Independent']],action:'Open recovery',next:'owner'};
    case 'owner':return {title:'Verify the workspace owner',status:'Verification required',blocked:true,detail:'Confirm ownership before opening the encrypted backup inventory.',
      items:[['Owner',w.session.verifiedPrimaryEmail!],['Workspace',w.installation.name]],action:'Verify owner',next:'checked',
      confirmation:'Use the simulated owner verification challenge.'};
    case 'checked':case 'storage':return {title:'Backup inventory',status:'Storage verified',blocked:false,detail:'Backup storage can be reached without the original workspace.',
      items:backup,action:'Review restore point',next:recovery+'?point='+point?.id};
    case 'cutover':return {title:'Verify the recovered workspace',status:'DNS unchanged',blocked:false,detail:'Check the recovered address and pinned services before switching traffic.',
      items:[['Recovered site','recovered.studio.example'],['Existing site','studio.example'],['Identity and worker','Verified']],action:'Review DNS records',
      next:'/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains'};
  }
}
