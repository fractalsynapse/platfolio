export interface PublicProposalEditionInput {
  id: string;
  expectedRevision: number;
  title: string;
  summary: string;
  document: string;
  changeNote: string;
}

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
