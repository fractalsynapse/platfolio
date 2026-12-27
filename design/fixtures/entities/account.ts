import type { Model } from '../../nav/src/server/contracts.ts';
import type { Scenario } from '../scenarios/index.ts';

export function account(scenario: Scenario, session: Model['Session'], spoke: boolean) {
  const emails: Model['EmailEntry'][] = [
    {id:'personal',address:session.verifiedPrimaryEmail!,primary:true,verified:scenario!=='unverified'},
    {id:'work',address:'adrian@work.example',primary:false,verified:true},
    {id:'alerts',address:'alerts@studio.example',primary:false,verified:scenario==='email-verified'},
  ];
  if (scenario==='unverified') delete session.verifiedPrimaryEmail;
  const federation: Model['Federation'] = scenario==='admin-federation-failed'?{enabled:true,status:'failed'}:scenario==='hub-disabled' ? {enabled:false,status:'disabled'} :
    {enabled:true,status:'ready',issuer:'https://hub.example/realms/platfolio',hubAccountLinked:scenario==='hub-linked'};
  const rules: Model['NotificationRule'][] = spoke ? [
    {id:'outages',source:{kind:'managed',teamId:'product-engineering',appId:'product-engineering-workbench',environment:'production'},
      event:'incident_opened',frequency:'immediate',recipient:{kind:'primary'},paused:false,emailStatus:'ready'},
    {id:'failures',source:{kind:'managed',teamId:'product-engineering'},event:'deployment_failed',frequency:'daily',
      recipient:{kind:'selected',emailId:'work'},paused:false,emailStatus:'ready'},
  ] : [];
  rules.push({id:'releases',source:{kind:'marketplace_follow',listingId:'field-notes'},event:'release_published',
    frequency:'weekly',recipient:{kind:'primary'},paused:false,emailStatus:'ready'});
  return {emails,rules,federation,email:true,follows:new Set(['field-notes']),continuation:'',linkPending:false,
    pending:new Set<string>(),resetSent:false,relay:scenario!=='relay-unavailable'};
}
