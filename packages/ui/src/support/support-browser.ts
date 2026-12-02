import { createContext } from 'react';
import type { SupportAttachment } from '@platfolio/api-contract/generated/types';
import type { FeedbackMessage } from './bridge.ts';

export interface SupportBrowser {
  readonly origin: string;
  readonly host: string | null;
  readonly parent: Window | null;
  readonly opener: Window | null;
  path(): string;
  lockScroll(): () => void;
  activeElement(): HTMLElement | null;
  openPopup(url: URL): Window | null;
  listen(receive: (message: FeedbackMessage, source: MessageEventSource | null, origin: string) => void): () => void;
  copy(text: string): Promise<void>;
  download(file: SupportAttachment): void;
}

export const SupportBrowserContext = createContext<SupportBrowser | null>(null);
