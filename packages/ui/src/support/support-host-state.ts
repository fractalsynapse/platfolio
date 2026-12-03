import * as React from 'react';

type FeedbackControl = { open: boolean; frozen: React.RefObject<boolean>; toggle: () => void; panelId: string };
export const SupportHostContext = React.createContext<FeedbackControl | null>(null);
