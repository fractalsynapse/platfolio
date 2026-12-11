export type PublicationDraftRecord = {
  teamId: string;
  id: string;
  kind: 'listing' | 'release';
  revision: string;
  document: object;
};

export interface SpokePublicationDrafts {
  listPublicationDrafts(teamId: string, kind: PublicationDraftRecord['kind']): Promise<PublicationDraftRecord[]>;
  readPublicationDraft(teamId: string, id: string): Promise<PublicationDraftRecord | undefined>;
  writePublicationDraft(record: PublicationDraftRecord, previousRevision?: string): Promise<PublicationDraftRecord | undefined>;
}
