import { Prisma } from '@prisma/client';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import {
  ONBOARDING_STATUS_CODE,
  sellerStatusCode,
} from '@/common/enums/legacy-status-codes';
import { ONBOARDING_STATUS_LABEL } from '@/common/messages/labels';

/** Everything needed to build request.user for a seller-panel login (a seller_users row). */
export const sellerMemberInclude = {
  seller: true,
  role: { include: { permissions: { include: { permission: true } } } },
} satisfies Prisma.SellerUserInclude;

export type SellerMemberWithRelations = Prisma.SellerUserGetPayload<{
  include: typeof sellerMemberInclude;
}>;

export function toSellerPrincipal(
  member: SellerMemberWithRelations,
): AuthenticatedSellerUser {
  const { seller, role } = member;
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    phone: member.mobile,
    sellerRole: role.code,
    isOwner: member.isOwner,
    permissions: role.permissions.map((rp) => rp.permission.code),
    seller: {
      id: seller.id,
      legalName: seller.legalName,
      displayName: seller.displayName,
      slug: seller.slug,
      email: seller.email,
      phone: seller.phone,
      status: sellerStatusCode(seller.accountStatus),
      accountStatus: seller.accountStatus,
      onboardingStatus: ONBOARDING_STATUS_CODE[seller.onboardingStatus],
      onboardingStatusKey: seller.onboardingStatus,
      onboardingStatusLabel: ONBOARDING_STATUS_LABEL[seller.onboardingStatus],
      riskStatus: seller.riskLevel,
    },
  };
}
