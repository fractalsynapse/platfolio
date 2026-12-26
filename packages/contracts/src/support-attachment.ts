export const feedbackFileLimit = 8 * 1024 * 1024;

export interface StagedSupportFile {
  id: string;
  name: string;
  mediaType: 'image/png' | 'image/jpeg' | 'text/plain';
  sizeBytes: number;
  screenshotRedacted?: true;
}

export interface SupportFileScope {
  projectId: string;
  reporter: string;
  origin: string;
}

export interface SupportFileUpload {
  metadata: StagedSupportFile;
  content: Uint8Array;
  key: string;
  now: string;
}
