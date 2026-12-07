export type DamageSeverity = 'minor' | 'moderate' | 'severe';

export interface Borrowing {
  id: string;
  memberId: string;
  bookId: string;
  borrowedAt: string;
  dueAt: string;
  returnedAt: string | null;
  returnCondition?: 'good' | 'damaged';
  damageSeverity?: DamageSeverity;
  borrowerResponsible?: boolean;
  repairCompletedAt?: string | null;
  lostAt?: string | null;
}

export interface ApiBorrowing {
  id: number;
  borrowerId: number;
  bookCopyId: number;
  policyId: number;
  borrowedDate: string;
  dueDate: string;
  returnedDate: string | null;
  issuedByUserId: number;
  receivedByUserId: number | null;
  createdTime: string;
  borrowingStatus: 'active' | 'returned' | 'lost';
  closedDate: string | null;
}

export interface CreateBorrowingRequest {
  borrowerId: number;
  bookCopyId: number;
}

export type ReturnCondition = 'good' | 'damaged' | 'lost';

export type ReturnBorrowingRequest =
  | { borrowingId: number; returnCondition: 'good' }
  | { borrowingId: number; returnCondition: 'damaged'; damageSeverity: DamageSeverity;
      borrowerResponsible: boolean; notes: string; returnLocationId: number }
  | { borrowingId: number; returnCondition: 'lost'; notes: string };

export interface ReturnBorrowingResult {
  borrowingId: number;
  overdueDays: number;
  overdueChargePerDay: number;
  overdueAmount: number;
  damageAmount: number;
  lossAmount: number;
  totalChargeAmount: number;
}

