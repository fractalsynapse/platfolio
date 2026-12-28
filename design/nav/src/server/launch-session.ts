import {createHash} from 'node:crypto';
import {current} from '../../../fixtures/runtime/session.ts';
export {redirect,sessionUnavailable} from '../../../../apps/web/src/server/session.ts';
export function sessionActionKey(_:unknown,action:string) {
  return createHash('sha256').update(current().id+action).digest('hex');
}
export function firstSignInActionKey(_:unknown,origin:string,spokeId:string,path:string,purpose='first-sign-in') {
  return sessionActionKey(_,origin+spokeId+path+purpose);
}
export function resumeFirstSignIn(){return false;}
export function confirmFirstSignIn(){return new Response(null,{status:303,headers:{location:'/sign-in'}});}
