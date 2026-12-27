import { id, otherUser, screens, email, app, type Screen } from './states.ts';

export interface Draft {
  memory?:number;
  fields: Record<string, { value:string; label:string }>;
  invitedId?: string;
  selectedRole?: string;
  selected?: string;
}
export function draft(screen:string):Draft {
  return {fields:{},...(screen===id('invited') ? {invitedId:'example-guest'} : {})};
}
export const route = '/dashboard/mockup-managed-app/';
export function edit(record:Draft, form:FormData) {
  switch(form.get('intent')) {
    case 'review-memory': {
      const memory = Number(form.get('memoryMiB'));
      if (form.get('service')!=='keycloak' || !Number.isSafeInteger(memory) || memory<1) return;
      record.memory=memory;
      return id('resize-review');
    }
    case 'recover':
    case 'revoke':
      record.selected = String(form.get('address'));
      return id(form.get('intent')==='recover'?'reset-review':'remove-review');
    case 'remove':
      return id('removed');
    case 'draft': {
      const target = String(form.get('target'));
      if (!screens.some(s=>s.id===target)) return;
      const prefix = String(form.get('platform'));
      for(const name of ['app-name','administrator','storage','environment','hosting','identity','github-repository']) {
        if(!form.has(name)) continue;
        const value = String(form.get(name)).slice(0,254);
        record.fields[prefix+':'+name] = {value,label:String(form.get(name+'-label') ?? value).slice(0,254)};
      }
      return target;
    }
  }
}
export function recipient(record:Draft,reset:boolean) {
  return record.selected ?? (reset?email:otherUser);
}

// Keep the same saved values on the review, operation and readback pages.
export function materialize(source: Screen, draft: Draft, platform: string): Screen {
  const result = structuredClone(source);
  const memory = (draft.memory ?? 1536)+' MiB';
  const name = draft.fields['app:app-name']?.value ?? app;
  const administrator = draft.fields['app:administrator']?.value ?? email;
  const resolve = (value:string) => value.replaceAll(app,()=>name).replace('1536 MiB',memory);
  if (!administrator && platform==='app') {
    result.sections=result.sections.filter(section=>section.title!=='First administrator');
  }
  result.title=resolve(result.title);
  result.subject=resolve(result.subject);
  if (result.notice) {
    result.notice.title=resolve(result.notice.title);
    result.notice.detail=resolve(result.notice.detail).replace(email,()=>recipient(draft,true));
  }
  for (const section of result.sections) for (const block of section.children) {
    if (block.kind==='facts') for (const row of block.rows) {
      const [label,value,field] = row;
      row[1] = field ? (draft.fields[platform+':'+field]?.label ?? value) || 'None selected' :
        (label==='Current role' || label==='Role removed') ? draft.selectedRole ?? value :
        label==='Recipient' ? recipient(draft,result.id===id('reset-review')) : resolve(value);
    }
    if (block.kind==='prose') block.text=resolve(block.text);
    if (block.kind==='progress') {
      if (!administrator) block.stages=block.stages.filter(stage=>stage[1]!==email);
      else for (const stage of block.stages) if (stage[1]===email) stage[1]=administrator;
    }
  }
  return result;
}
