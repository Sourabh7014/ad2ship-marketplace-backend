import {
  BusinessType,
  SellerAccountStatus,
  SellerOnboardingStatus,
  UserStatus,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  ONBOARDING_STATUS_CODE,
  sellerStatusCode,
} from '@/common/enums/legacy-status-codes';
import {
  BUSINESS_TYPE_LABEL,
  ONBOARDING_STATUS_LABEL,
} from '@/common/messages/labels';

/**
 * Seller-panel account responses. Sources are seller_users rows loaded with
 * `sellerMemberInclude` (user, seller, role + permissions).
 */

/** The store in a login / register answer. */
export class SellerSummaryResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  legalName: string;

  @Expose()
  displayName: string;

  @Expose()
  slug: string;

  /** Legacy code: 0 active, 1 suspended / blocked. */
  @Expose()
  @Transform(({ obj }) =>
    sellerStatusCode(obj.accountStatus as SellerAccountStatus),
  )
  status: number;

  /** Legacy code 1–6 (DRAFT … REJECTED). */
  @Expose()
  @Transform(
    ({ obj }) =>
      ONBOARDING_STATUS_CODE[obj.onboardingStatus as SellerOnboardingStatus],
  )
  onboardingStatus: number;

  @Expose()
  @Transform(({ obj }) => obj.onboardingStatus)
  onboardingStatusKey: SellerOnboardingStatus;

  @Expose()
  @Transform(
    ({ obj }) =>
      ONBOARDING_STATUS_LABEL[obj.onboardingStatus as SellerOnboardingStatus],
  )
  onboardingStatusLabel: string;
}

/** The logged-in person in a login / register answer: users row + `sellerRole`. */
export class SellerAuthUserResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  email: string;

  @Expose()
  phone: string | null;

  @Expose()
  sellerRole: string;
}

/** `data` of POST auth/login and auth/register (the token goes in `auth_token`). */
export class SellerAuthResource extends BaseResource {
  @Expose()
  @Transform(({ obj }) =>
    SellerAuthUserResource.transform({
      ...obj.user,
      sellerRole: obj.role.code,
    }),
  )
  user: SellerAuthUserResource;

  @Expose()
  @Type(() => SellerSummaryResource)
  seller: SellerSummaryResource;
}

/** The store in GET auth/me: summary + contact, KYC basics, first GSTIN and category. */
export class CurrentSellerResource extends SellerSummaryResource {
  @Expose()
  email: string;

  @Expose()
  phone: string;

  @Expose()
  accountStatus: SellerAccountStatus;

  @Expose()
  @Transform(({ obj }) => obj.riskLevel)
  riskStatus: string;

  @Expose()
  businessType: BusinessType | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.businessType
      ? BUSINESS_TYPE_LABEL[obj.businessType as BusinessType]
      : null,
  )
  businessTypeLabel: string | null;

  @Expose()
  pan: string | null;

  @Expose()
  gstin: string | null;

  @Expose()
  category: string | null;
}

/** GET / PATCH auth/me. Source: the member row plus `{ gstin, category }`. */
export class SellerMeResource extends BaseResource {
  @Expose()
  @Transform(({ obj }) => obj.user.id)
  id: string;

  @Expose()
  @Transform(({ obj }) => obj.user.name)
  name: string;

  @Expose()
  @Transform(({ obj }) => obj.user.email)
  email: string;

  @Expose()
  @Transform(({ obj }) => obj.user.phone)
  phone: string | null;

  @Expose()
  @Transform(() => 'seller')
  role: string;

  /** Legacy code: 0 active, 1 inactive. */
  @Expose()
  @Transform(({ obj }) => (obj.user.status === UserStatus.ACTIVE ? 0 : 1))
  status: number;

  @Expose()
  @Transform(({ obj }) => obj.role.code)
  sellerRole: string;

  @Expose()
  isOwner: boolean;

  @Expose()
  @Transform(({ obj }) =>
    (obj.role.permissions as { permission: { code: string } }[]).map(
      (rp) => rp.permission.code,
    ),
  )
  permissions: string[];

  @Expose()
  @Transform(({ obj }) =>
    CurrentSellerResource.transform({
      ...obj.seller,
      gstin: obj.gstin,
      category: obj.category,
    }),
  )
  seller: CurrentSellerResource;
}

/** POST auth/check-old-password. */
export class PasswordCheckResource extends BaseResource {
  @Expose()
  valid: boolean;
}
