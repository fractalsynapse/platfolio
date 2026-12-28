export interface ProgressMilestone {
  title: string;
  description: string;
  status: string;
  tone: 'neutral' | 'success' | 'attention';
  active?: boolean;
}
