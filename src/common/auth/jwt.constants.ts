/**
 * Seller and admin tokens share JWT_SECRET but are bound to different audiences,
 * so a seller token can never be used on /admin-api (and vice versa).
 * There is deliberately NO fallback secret: the app refuses to start without JWT_SECRET.
 */
export const JWT_ISSUER = 'ad2ship-marketplace';
export const SELLER_JWT_AUDIENCE = 'ad2ship-seller';
export const ADMIN_JWT_AUDIENCE = 'ad2ship-admin';

/** Authenticated principal that the JWT strategies attach to request.user. */
export interface AuthenticatedSellerUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  sellerRole: string;
  isOwner: boolean;
  permissions: string[];
  seller: {
    id: string;
    legalName: string;
    displayName: string;
    slug: string;
    email: string;
    phone: string;
    /** Legacy numeric codes kept for the existing seller panel: 0 active, 1 suspended / blocked. */
    status: number;
    accountStatus: string;
    /** Legacy numeric code 1–6 (DRAFT … REJECTED). */
    onboardingStatus: number;
    /** Machine value, e.g. "UNDER_REVIEW". */
    onboardingStatusKey: string;
    /** Text for screens, e.g. "Under review". */
    onboardingStatusLabel: string;
    riskStatus: string;
  };
}

export interface AuthenticatedAdminUser {
  id: string;
  name: string;
  email: string;
  roles: string[];
  permissions: string[];
}
