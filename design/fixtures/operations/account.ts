import type { World } from '../entities/world.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import { ok, missing, problem, empty } from './response.ts';

export const linkState = 'local'.padEnd(43,'_');
const expiresAt = '2026-12-26T15:34:00Z';
const relayDown = problem(503,'Email delivery is unavailable. Try again when the workspace mail relay is ready.');

export function accountOperation(w:World, operation:string, path:Record<string,string>, body:Record<string,string>,
  request:Request, page:(items:unknown[])=>ReturnType<typeof ok>) {
  const a = w.account;
  const email = a.emails.find(e=>e.id===path.emailId);
  const rule = a.rules.find(r=>r.id===path.ruleId);
  function delivery(r: Model['NotificationRule']) {
    const recipient = a.emails.find(e=>r.recipient.kind==='primary' ? e.primary : e.id===r.recipient.emailId);
    r.emailStatus = r.paused ? 'paused' : !recipient?.verified ? 'recipient_unverified' : a.email ? 'ready' : 'disabled';
    return r;
  }
  if ((operation==='updateNotificationRule' || operation==='setNotificationPreferences') &&
    request.headers.get('if-match')!=='"'+w.revision+'"') return problem(412,'These settings changed. Refresh and try again.');
  switch (operation) {
    case 'listEmails': return page(a.emails);
    case 'addEmail': {
      if (w.installation.role!=='hub') return problem(403,'Manage addresses on the hub.');
      const address = body.address!.trim().toLowerCase();
      const existing = a.emails.find(e=>e.address===address);
      if (existing) return ok(existing);
      const entry = {id:'address-'+w.revision,address,verified:false,primary:false};
      a.emails.push(entry);
      a.pending.add(entry.id);
      return ok(entry);
    }
    case 'sendEmailVerification':
      if (!email) return missing;
      if (!a.relay) return relayDown;
      a.pending.add(email.id);
      return ok({accepted:true});
    case 'confirmEmailVerification':
      if (!email || !a.pending.delete(email.id)) return missing;
      email.verified=true;
      if (email.primary) w.session.verifiedPrimaryEmail=email.address;
      return ok(email);
    case 'setPrimaryEmail':
      if (!email) return missing;
      if (!email.verified) return problem(422,'Verify this email first.');
      for (const e of a.emails) e.primary=e===email;
      w.session.verifiedPrimaryEmail=email.address;
      return ok(email);
    case 'removeEmail':
      if (!email) return missing;
      if (email.primary) return problem(409,'Choose another primary email first.');
      a.emails.splice(a.emails.indexOf(email),1);
      a.pending.delete(email.id);
      return empty;
    case 'sendPasswordReset':
      if (!w.session.verifiedPrimaryEmail) return problem(422,'Verify your primary email first.');
      if (!a.relay) return relayDown;
      a.resetSent=true;
      return ok({accepted:true});
    case 'listPlatformFollows': return page(w.listings.filter(l=>a.follows.has(l.id)));
    case 'followPlatform':
    case 'unfollowPlatform':
      if (!w.listings.some(l=>l.id===path.listingId)) return missing;
      if (operation==='followPlatform') a.follows.add(path.listingId!);
      else a.follows.delete(path.listingId!);
      return empty;
    case 'getNotificationPreferences': return a.relay ? ok({email:a.email}) : relayDown;
    case 'setNotificationPreferences':
      if (!a.relay) return relayDown;
      a.email=(body as unknown as Model['NotificationPreference']).email;
      return ok({email:a.email});
    case 'listNotificationRules': return page(a.rules.map(delivery));
    case 'getNotificationRule': return rule ? ok(delivery(rule)) : missing;
    case 'createNotificationRule':
    case 'updateNotificationRule': {
      if (!rule && operation==='updateNotificationRule') return missing;
      const input = body as unknown as Model['NotificationRuleWrite'];
      const { source, recipient } = input;
      if (source.kind==='managed' && (!w.teams.some(t=>t.id===source.teamId) || (source.appId &&
        !w.apps.some(app=>app.teamId===source.teamId && app.id===source.appId &&
          (!source.environment || app.environments.includes(source.environment)))))) return missing;
      if (source.kind==='marketplace_follow' && source.listingId && !a.follows.has(source.listingId)) return missing;
      if (recipient.kind==='selected' && !a.emails.some(e=>e.id===recipient.emailId && e.verified))
        return problem(422,'Choose a verified address.');
      if (rule) return ok(delivery(Object.assign(rule,input)));
      const created = delivery({...input,id:'rule-'+w.revision,emailStatus:'ready'});
      a.rules.push(created);
      return ok(created,201);
    }
    case 'removeNotificationRule':
      if (!rule) return missing;
      a.rules.splice(a.rules.indexOf(rule),1);
      return empty;
    case 'getFederation': return w.installation.role==='spoke' ? ok(a.federation) : missing;
    case 'createContinuation':
      if (body.routeId!=='account-sign-in') return missing;
      a.continuation='sign-in-'+w.revision;
      return ok({id:a.continuation,expiresAt});
    case 'beginHubLink':
      if (w.installation.role!=='spoke' || !a.federation.enabled || a.federation.hubAccountLinked ||
          !a.continuation || a.continuation!==body.continuation) return missing;
      a.continuation='';
      a.linkPending=true;
      return ok({id:'link',href:w.installation.origin+'/identity/link',expiresAt});
    case 'confirmHubLink':
      if (!a.linkPending || body.state!==linkState || body.issuer!==a.federation.issuer || body.code!=='example') return missing;
      a.linkPending=false;
      a.federation.hubAccountLinked=true;
      return empty;
    case 'unlinkHubAccount':
      if (!a.federation.hubAccountLinked) return missing;
      a.federation.hubAccountLinked=false;
      return empty;
  }
}
