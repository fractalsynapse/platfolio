import type { components } from '@platfolio/api-contract/product-types';

export interface WorkspaceProps {
  title: string;
  team?: components['schemas']['Team'];
  teams?: components['schemas']['Team'][];
  account?: { name: string; avatar?: string | undefined } | undefined;
  accountLayout?: boolean;
  setup?: boolean | undefined;
  administration?: boolean | undefined;
  navigationPath?: string | undefined;
}
