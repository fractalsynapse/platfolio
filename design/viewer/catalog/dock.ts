// Source scenario, indexed intent, kind, outcome and accessible control name.
export const dockSteps = {
  hub:['Open Feedback','open','feedback','Feedback'],
  feedback:['My feedback','open','feedback-submit','My feedback'],
  'report-attachments':['Inspect screenshot','open','report-attachments','Download dns-check.png'],
  'report-upload-retry':['Retry upload','submit','report-sent','Send feedback'],
  'domains-before':['Open Feedback','open','report-dock','Feedback'],
  'domains-details':['Open Feedback','open','report-dock','Feedback'],
  'report-metadata':['Review screenshot','open','report-preview','Capture page'],
  "report-failed": [
    "Send feedback",
    "recovery",
    "report-sent",
    "Send feedback"
  ],
  "feedback-submit": [
    "Send feedback",
    "open",
    "report-sent",
    "Send feedback"
  ],
  "report-form": [
    "Send feedback",
    "submit",
    "report-sent",
    "Send feedback"
  ],
  "report-files": [
    "Send feedback",
    "submit",
    "report-sent",
    "Send feedback"
  ],
  "report-unsupported": [
    "Attach a file",
    "open",
    "report-files",
    "Files"
  ],
  "report-unavailable": [
    "Attach a file",
    "recovery",
    "report-files",
    "Files"
  ],
  "report-dock-preview": [
    "Expand preview",
    "open",
    "report-expand",
    "Actual size"
  ],
  "report-expand": [
    "Return to preview",
    "open",
    "report-preview",
    "Fit screenshot"
  ],
  "report-preview": [
    "Back to feedback",
    "open",
    "report-files",
    "Attach screenshot"
  ],
  "report-redacted": [
    "Expand preview",
    "open",
    "report-expand",
    "Actual size"
  ],
  "report-dock-attachment": [
    "Review attachment",
    "open",
    "report-preview",
    "Capture page"
  ]
} as const;
export type DockStep = keyof typeof dockSteps;

// These entries use different controls on the same host route. Each requires
// evidence from the embedded document and the surrounding capture UI.
export const dockEntries={
  evidence:['report-dock-list','report-attachments','Open PF-1047 with the submitted DNS evidence','DNS verification status disappears after I reopen Domains'],
  compose:['report-dock-list','report-form','Return to an empty private report','Submit'],
  mine:['report-form','report-mine','Find my previous private reports','My feedback'],
  capture:['report-dock','report-dock-preview','Preview the current Domains tab','Capture page'],
  redact:['report-preview','report-redacted','Attach the reviewed redacted image','Attach screenshot'],
  together:['report-files','report-dock-attachment','Add a redacted image while retaining the DNS file','Capture page'],
} as const;
export type DockEntry=keyof typeof dockEntries;

// Draft edits do not create a funding intent. The separate creditRequest
// actions are responsible for proving that boundary.
export const creditDrafts={
  received:['report-sent','report-after-send','Read my new DNS report',0,1],
  choose:['report-after-send','report-choose','Propose two credits',1,2],
  free:['report-choose','report-free','Reduce the draft to one credit',2,1],
  allocate:['report-free','report-allocate','Change the draft to three credits',1,3],
} as const;
export type CreditDraft=keyof typeof creditDrafts;

export const dockConditions={
  metadata:'Read the supplied Domains page context',
  rejected:'Inspect a refused reporter session',
  unsupported:'Keep writing without a capture API',
  unavailable:'Keep writing without media devices',
  failed:'Retain the message when the report service fails',
  'upload-retry':'Retain the DNS attachment when the upload fails',
} as const;
export type DockCondition=keyof typeof dockConditions;
