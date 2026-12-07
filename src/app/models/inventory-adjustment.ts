import type { DamageSeverity } from './borrowing';

export type InventoryAdjustmentReason =
  | 'purchase'
  | 'donation'
  | 'missing'
  | 'damaged'
  | 'borrower-lost'
  | 'repair-completed';

export interface InventoryAdjustment {
  id: string;
  bookId: string;
  reason: InventoryAdjustmentReason;
  quantity: number;
  totalCopiesChange: number;
  availableCopiesChange: number;
  note: string;
  adjustedAt: string;
  adjustedBy: string;
  borrowingId?: string;
  memberId?: string;
  damageSeverity?: DamageSeverity;
  borrowerResponsible?: boolean;
}

export interface ApiInventoryAdjustment {
  id: number;
  bookCopyId: number;
  action: string;
  previousStatus: string;
  newStatus: string;
  previousLocationId: number;
  newLocationId: number;
  notes: string;
  adjustDate: string;
  borrowingId: number | null;
  adjustedByUserId: number;
  createdTime: string;
  damageSeverity: string | null;
  borrowerResponsible: boolean | null;
}

export type InventoryStatus = 'available' | 'damaged' | 'lost' | 'discarded';
export interface ChangeCopyStatusRequest {
  bookCopyId: number;
  previousStatus: string;
  newStatus: InventoryStatus;
  notes: string;
  borrowingId: number | null;
}
export interface RelocateCopyRequest {
  bookCopyId: number;
  previousLocationId: number;
  newLocationId: number;
  notes: string;
}
