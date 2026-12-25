import { z } from 'zod';

export const PublicProposalEditionInputSchema = z.object({
  id: z.uuid(),
  expectedRevision: z.number().int().min(0).max(2_147_483_646),
  title: z.string().min(1).max(160),
  summary: z.string().min(1).max(4000),
  topic: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).optional(),
  document: z.string().min(1).max(24000),
  changeNote: z.string().min(1).max(500),
}).strict();
export type PublicProposalEditionInput = z.infer<typeof PublicProposalEditionInputSchema>;

export const PublicProposalEditionReceiptSchema = PublicProposalEditionInputSchema.pick({ id: true, changeNote: true }).extend({
  revision: z.number().int().min(1).max(2_147_483_647),
  publishedAt: z.iso.datetime(),
}).strict();

export interface PublicProposalEdition extends Omit<PublicProposalEditionInput, 'expectedRevision'> {
  revision: number;
  publishedAt: string;
}

export interface PublicProposalEditionStore {
  listLatestPublicProposalEditions(projectId: string): Promise<{ proposalId: string; edition: PublicProposalEdition }[]>;
  listPublicProposalEditions(projectId: string, proposalId: string): Promise<PublicProposalEdition[]>;
  publishPublicProposalEdition(projectId: string, proposalId: string, input: PublicProposalEditionInput, at: string):
    Promise<PublicProposalEdition | 'missing' | 'conflict'>;
}

export function reviewedProposalSections(document: string) {
  const required = ['Problem', 'Proposed outcome', 'Acceptance criteria'];
  const sections = document.split(/^#{1,6}\s+/m).slice(1);
  return required.every(title => sections.some(section => {
    const newline = section.indexOf('\n');
    return newline > 0 && section.slice(0, newline).trim().toLowerCase() === title.toLowerCase() &&
      section.slice(newline + 1).trim().length > 0;
  }));
}
