export type RuleSeverity = 'minor' | 'moderate' | 'severe' | 'lost';
export type RuleCalculation = 'fixed' | 'percentage';

export interface PolicyRule {
  severity: RuleSeverity;
  calculationType: RuleCalculation;
  calculationValue: number;
}

export interface CreatePolicyRequest {
  borrowingDurationDays: number;
  maxBooksPerUser: number;
  maxReservePerUser: number;
  reservationPickupHours: number;
  overdueChargePerDay: number;
  effectiveFrom: string;
  damageRules: PolicyRule[];
}

export interface LibraryPolicy extends CreatePolicyRequest {
  id: number;
  createdBy: number;
  createdTime: string;
}
