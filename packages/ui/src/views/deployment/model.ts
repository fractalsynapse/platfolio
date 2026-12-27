export type Action = { label: string; target: string; tone?: 'primary' | 'secondary' | 'danger' };
export type Fact = [label: string, value: string, field?: string];
export type Stage = [title: string, description: string, status: 'Done' | 'Checking' | 'Waiting' | 'Pending'];
export type Body =
  | { kind: 'facts'; rows: Fact[] }
  | { kind: 'field'; label: string; value: string; type: 'text' | 'email' | 'password' }
  | { kind: 'prose'; text: string }
  | { kind: 'progress'; label: string; stages: Stage[] };
export type Section = { title: string; children: Body[] };
