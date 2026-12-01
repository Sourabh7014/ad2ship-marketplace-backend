import { SellerAccountStatus, SellerOnboardingStatus } from '@prisma/client';

/**
 * The DB stores real enums. The existing seller-panel frontend reads numeric codes
 * (onboardingStatus 1–6, status 0/1), so API responses keep those numbers and add a
 * `*Label` string next to them. New frontend code should use the labels.
 */
export const ONBOARDING_STATUS_CODE: Record<SellerOnboardingStatus, number> = {
  DRAFT: 1,
  SUBMITTED: 2,
  UNDER_REVIEW: 3,
  NEEDS_CORRECTION: 4,
  APPROVED: 5,
  REJECTED: 6,
};

/** 0 = active, 1 = suspended / blocked (old "status" column semantics). */
export function sellerStatusCode(status: SellerAccountStatus): number {
  return status === SellerAccountStatus.ACTIVE ? 0 : 1;
}
