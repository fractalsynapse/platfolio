import { id, otherUser, screens, email } from './states.ts';

export interface Draft {
  memory?:number;
  fields: Record<string, { value:string; label:string }>;
  invitation?: {address:string; role:string};
  selected?: string;
  removed?: string;
}
export function draft(screen:string):Draft {
  return { fields:{}, ...(screen===id('removed') ? {removed:otherUser} : {}) };
}
export const route = '/dashboard/mockup-managed-app/';
export function edit(record:Draft, form:FormData) {
  const recipient = String(form.get('grantId') ?? '');
  switch(form.get('intent')) {
    case 'review-memory': {
      const memory = Number(form.get('memoryMiB'));
      if (form.get('service')!=='keycloak' || !Number.isSafeInteger(memory) || memory<1) return;
      record.memory=memory;
      return id('resize-review');
    }
    case 'recover':
    case 'revoke':
      record.selected = recipient;
      return id(form.get('intent')==='recover'?'reset-review':'remove-review');
    case 'remove':
      record.removed = record.selected ?? otherUser;
      return id('removed');
    case 'draft': {
      const target = String(form.get('target'));
      if (!screens.some(s=>s.id===target)) return;
      const prefix = String(form.get('platform'));
      for(const name of ['app-name','administrator','storage','environment','hosting','identity','github-repository']) {
        if(!form.has(name)) continue;
        const value = String(form.get(name)).slice(0,254);
        record.fields[prefix+name] = {value,label:String(form.get(name+'-label') ?? value).slice(0,254)};
      }
      return target;
    }
    case null: {
      const address = String(form.get('address'));
      const role = String(form.get('role'));
      if (!/^[^@\s]+@[^@\s]+$/.test(address) || !['Administrator','Member'].includes(role)) return;
      record.invitation = {address,role};
      return id('invited');
    }
  }
}
export function recipient(record:Draft,reset:boolean) {
  return record.selected ?? (reset?email:otherUser);
}
