import {adminMail,adminMessage} from './admin-mail.ts';
import type {World} from '../entities/world.ts';
import {registryMail,registryMessage} from './registry-mail.ts';
import {listingMail,listingMessage} from './listing-mail.ts';

export const studioMail={...registryMail,...listingMail,...adminMail};
export type StudioMail=keyof typeof studioMail;
export function studioMessage(source:World,target:World,event:StudioMail,origin:string) {
  return event==='initial' || event==='repository' ? registryMessage(source,target,event,origin)
    : event==='checked' || event==='local' || event==='verified'?adminMessage(source,target,event,origin)
    : listingMessage(source,target,event,origin);
}
