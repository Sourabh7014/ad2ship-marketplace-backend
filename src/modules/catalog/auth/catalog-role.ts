import { Request } from 'express';
import {
  ADMIN_JWT_AUDIENCE,
  AuthenticatedAdminUser,
  AuthenticatedSellerUser,
  CUSTOMER_JWT_AUDIENCE,
  SELLER_JWT_AUDIENCE,
} from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import type { AdminContext } from '@/modules/admin/admin-access';

/**
 * Who calls a /products, /categories or /departments route. Each panel keeps its own login
 * table and token audience; the catalog routes accept any of them and tell them apart here.
 */
export const CatalogRole = {
  /** Shopper (customer app). Only the public routes; no catalog route needs a shopper token. */
  USER: 'USER',
  SELLER: 'SELLER',
  ADMIN: 'ADMIN',
} as const;
export type CatalogRole = (typeof CatalogRole)[keyof typeof CatalogRole];

/** request.catalogActor, set by RolesGuard once the token is verified. */
export type CatalogActor = SellerCatalogActor | AdminCatalogActor;

export interface SellerCatalogActor {
  role: typeof CatalogRole.SELLER;
  sellerId: string;
  /** seller_users.id */
  userId: string;
  /** sellers.onboarding_status, e.g. "APPROVED". */
  onboardingStatus: string;
}

export interface AdminCatalogActor {
  role: typeof CatalogRole.ADMIN;
  /** admins.id */
  adminId: string;
}

const ROLE_BY_AUDIENCE: Record<string, CatalogRole> = {
  [SELLER_JWT_AUDIENCE]: CatalogRole.SELLER,
  [ADMIN_JWT_AUDIENCE]: CatalogRole.ADMIN,
  [CUSTOMER_JWT_AUDIENCE]: CatalogRole.USER,
};

export function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const [scheme, token] = header.trim().split(/\s+/);
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/**
 * The role a token CLAIMS, read from its `aud` without checking the signature. It only picks
 * which JWT strategy verifies the token next (that strategy checks signature, audience, issuer
 * and session), so a forged `aud` just ends in that strategy's 401.
 */
export function claimedRole(token: string): CatalogRole | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const { aud } = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { aud?: unknown };
    const audiences = Array.isArray(aud) ? aud : [aud];
    for (const a of audiences)
      if (typeof a === 'string' && ROLE_BY_AUDIENCE[a])
        return ROLE_BY_AUDIENCE[a];
    return null;
  } catch {
    return null;
  }
}

export function sellerCatalogActor(
  user: AuthenticatedSellerUser,
): SellerCatalogActor {
  return {
    role: CatalogRole.SELLER,
    sellerId: user.seller.id,
    userId: user.id,
    onboardingStatus: user.seller.onboardingStatusKey,
  };
}

export function adminCatalogActor(
  admin: AuthenticatedAdminUser,
): AdminCatalogActor {
  return { role: CatalogRole.ADMIN, adminId: admin.id };
}

/** The admin behind an admin-only route, for the audit log (AdminContext). */
export function adminContextOf(actor: CatalogActor): AdminContext {
  if (actor.role !== CatalogRole.ADMIN) throw new AppError('FORBIDDEN');
  return { userId: actor.adminId };
}
