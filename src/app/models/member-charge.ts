import type { DamageSeverity } from './borrowing';

export interface MemberCharge {
  id: string;
  memberId: string;
  borrowingId: string;
  bookId: string;
  reason: 'borrower-lost-book' | 'borrower-damaged-book' | 'late-return';
  amount: number;
  damageSeverity?: DamageSeverity;
  bookPriceAtIssue?: number;
  issuedAt: string;
  paymentDueAt: string;
  status: 'unpaid' | 'paid' | 'waived';
  paidAt: string | null;
  waivedAt?: string | null;
  waiverReason?: string | null;
}

export type PaymentMethod = 'cash' | 'bank_transfer' | 'qr';

export interface ApiMemberCharge {
  id: number;
  borrowingId: number;
  reason: string;
  amount: number;
  issuedDate: string;
  paymentDueDate: string | null;
  chargeStatus: string;
  issuedByUserId: number;
  createdTime: string;
  inventoryAdjustmentId: number | null;
  damageRuleId: number | null;
  replacementCostAtAssessment: number | null;
  damageSeverity: string | null;
  calculationType: string | null;
  calculationValue: number | null;
  paymentMethod: string | null;
  paymentProof: string | null;
  paymentRecordedByUserId: number | null;
  paymentDate: string | null;
}
