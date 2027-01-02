import {current} from '../../../fixtures/runtime/session.ts';
import { timestamp, type World } from '../../../fixtures/entities/world.ts';
import type { Model } from './contracts.ts';

const missing = () => new Response('Unavailable in this review session', {status:404});
export async function feedback(request: Request, state: World) {
  if (state.scenario==='connect-feedback') return externalSession(request);
  const path = new URL(request.url);
  if (path.pathname === '/feedback-handoff') return Response.json({ code: 'x'.repeat(43) });
  if (path.searchParams.has('upload')) {
    if (state.interrupted && state.mode==='upload-retry') {
      state.interrupted=false;
      return new Response(null,{status:503});
    }
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File) || file.size > 10_000_000 || state.attachments.size >= 32) return new Response(null,{status:413});
    const id = crypto.randomUUID();
    state.attachments.set(id,{file,metadata:{ id,name:file.name,mediaType:file.type || 'application/octet-stream',
      sizeBytes:file.size,screenshotRedacted:form.get('screenshotRedacted')==='true' }});
    return Response.json({id});
  }
  const {action,id,payload} = await request.json();
  const report = state.reports.get(id);
  switch(action) {
    case 'session': return state.mode==='rejected'?new Response(null,{status:403}):Response.json({
      sessionCredential:'s'.repeat(43),
      ...(state.mode==='metadata' && {pageContext:['Domains','Studio Workbench','Staging']}),
    });
    case 'priority': {
      const credits=payload?.credits;
      if (!report || !Number.isInteger(credits) || credits<0 || credits>100 ||
        !['received','clarification_needed','under_review'].includes(report.status)) return missing();
      const key=id==='pf-1047' && !state.intents.has('review-dns')?'review-dns':'review-'+state.intents.size;
      state.intents.set(key,{id:key,reportId:id,credits,confirmed:false,stale:state.mode==='changed'});
      return Response.json({href:state.fundingOrigin+'/priority-credits/feedback/'+key});
    }
    case 'submit': {
      if (state.interrupted) {
        state.interrupted=false;
        return new Response(null,{status:503});
      }
      const attachments = (payload.attachmentIds ?? []).map((key:string)=>state.attachments.get(key)?.metadata);
      if (attachments.some((file:unknown)=>!file) || !payload.message) return missing();
      const firstReceipt=state.scenario==='report-sent' && !state.reports.has('pf-1047');
      const recordId=firstReceipt?'pf-1047':id;
      const entry: Model['Feedback'] = {id:recordId,kind:payload.kind,context:payload.context,message:payload.message,
        attachments,status:'received',createdAt:timestamp};
      state.reports.set(recordId,entry);
      return Response.json({id:recordId});
    }
    case 'list': return Response.json({items:[...state.reports.values()]});
    case 'detail': return report ? Response.json(report) : missing();
    case 'messages': return Response.json({items:state.messages.get(id) ?? []});
    case 'reply': {
      if (!report) return missing();
      const thread = state.messages.get(id) ?? [];
      thread.push({id:payload.id,authorKind:'reporter',createdAt:timestamp,message:payload.message});
      state.messages.set(id,thread);
      return Response.json({id:payload.id});
    }
    case 'attachment': {
      const file = state.attachments.get(payload);
      if (!file || !report?.attachments?.some(v=>v.id===payload)) return missing();
      return new Response(file.file,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment'}});
    }
    default: return new Response('Unsupported feedback action', {status:501});
  }
}

async function externalSession(request:Request) {
  const input=await request.json();
  const auth=request.headers.get('authorization');
  const result=input.action==='session' && current().reporterGrant?.redeem({...input,handoff:auth?.slice(7)},auth);
  return result?Response.json(result):new Response(null,{status:403});
}
