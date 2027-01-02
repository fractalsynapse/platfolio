import type {Screen} from './index.ts';
type Action=NonNullable<Screen['actions']>[number];
// Reading a submitted file leaves the report in place. A successful re-upload delivers the report.
export const reportMoves=new Map<string,{previous:Action;destination:string}>([
  ['embed-support-platfolio-feedback-pf-1047-team-credits-draft-attachments-201f29e8/Inspect screenshot',{
    previous:{label:'Inspect screenshot',kind:'open',destination:'embed-support-platfolio-submit-team-credits-draft-screenshot-review-9bf9c182',control:{role:'link',name:'Domains'}},
    destination:'embed-support-platfolio-feedback-pf-1047-team-credits-draft-attachments-201f29e8',
  }],
  ['embed-support-platfolio-submit-team-credits-draft-upload-interrupted-7f880350/Retry upload',{
    previous:{label:'Retry upload',kind:'submit',destination:'embed-support-platfolio-submit-team-credits-draft-attachments-16d86ea2'},
    destination:'dashboard-teams-fractalsynapse-feedback-spoke-sent-d5fb0f47',
  }],
]);
