// Source scenario, indexed intent, kind, outcome and accessible control name.
export const dockSteps = {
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
  compose:['report-dock-list','report-form','Return to an empty private report','Submit'],
  mine:['report-form','report-mine','Find my previous private reports','My feedback'],
  capture:['report-dock','report-dock-preview','Preview the current Domains tab','Capture page'],
  redact:['report-preview','report-redacted','Attach the reviewed redacted image','Attach screenshot'],
  together:['report-files','report-dock-attachment','Add a redacted image while retaining the DNS file','Capture page'],
} as const;
export type DockEntry=keyof typeof dockEntries;
