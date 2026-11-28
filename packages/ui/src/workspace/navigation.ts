import { createContext } from 'react';

export interface WorkspaceNavigation {
  readonly pathname: string;
  readonly navigate: (path: string) => void;
  readonly signOut: () => void;
  readonly installationRole?: 'hub' | 'private';
  readonly railwayResult?: 'connected' | 'retry';
}

export const WorkspaceNavigationContext = createContext<WorkspaceNavigation | null>(null);
