export function creditProjectName(projectId: string) {
  return projectId.split(/[.-]/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

export interface ProjectCreditFunding {
  projectName: string;
  teamName: string;
  step: 'overview' | 'quantity' | 'review' | 'expired' | 'pending' | 'paid';
  quantity?: number;
  nextQuantity?: number;
  maxQuantity: number;
  amountMinor: number;
  unitAmountMinor: number;
  creditMonth: string;
  expiresOn: string;
  renewsOn: string;
  base: string;
  invoiceRef?: string;
  invoiceHref?: string;
  failure?: string;
  blocked?: boolean;
  ending?: boolean;
  nextAmountMinor?: number;
  submit?: { key: string; offerRevision: number; effectiveAt: string; currency: string; amountMinor: number; subscriptionRevision?: number };
  checkoutPaused?: boolean;
  paymentAction?: string;
  renewal?: boolean;
}
