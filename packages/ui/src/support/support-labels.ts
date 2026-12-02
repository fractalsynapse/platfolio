import type { SupportReport } from '@platfolio/api-contract/generated/types';

export const feedbackTypes = {
  issue: 'Issue', idea: 'Idea', question: 'Question', 'general-feedback': 'General feedback',
} satisfies Record<SupportReport['type'], string>;
export const feedbackStatuses = {
  received: 'Received', 'under-review': 'Under review', 'needs-clarification': 'Needs clarification',
  proposed: 'Proposed', closed: 'Closed',
} satisfies Record<SupportReport['status'], string>;
