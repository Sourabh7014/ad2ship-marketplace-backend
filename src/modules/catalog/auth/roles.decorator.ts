import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CatalogActor, CatalogRole } from './catalog-role';

export const IS_PUBLIC_KEY = 'catalog_is_public';
export const ROLE_GRANTS_KEY = 'catalog_role_grants';

/**
 * The roles that may call a route, each with the permission code its login needs
 * (seller_permissions for SELLER, admin_permissions for ADMIN):
 *   @Roles({ SELLER: CATALOG_MANAGE, ADMIN: ADMIN_PERMISSION.CATALOG_QC })
 */
export type RoleGrants = Partial<Record<Exclude<CatalogRole, 'USER'>, string>>;

/** No token needed. RolesGuard lets the request through without looking at it. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Token of one of these roles + that role's permission. A route under RolesGuard with neither
 * @Public() nor @Roles() is closed (403), so a forgotten decorator never opens a route.
 */
export const Roles = (grants: RoleGrants) => {
  const who = Object.entries(grants)
    .map(([role, permission]) => `${role} (${permission})`)
    .join(', ');
  return applyDecorators(
    SetMetadata(ROLE_GRANTS_KEY, grants),
    ...Object.keys(grants).map((role) => ApiBearerAuth(role.toLowerCase())),
    ApiUnauthorizedResponse({
      description: 'No token, or it is expired, revoked or tampered with.',
    }),
    ApiForbiddenResponse({
      description: `Allowed: ${who}. Other roles, missing permission or not the owner → 403.`,
    }),
  );
};

/** The verified caller of a @Roles() route (request.catalogActor). */
export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): CatalogActor =>
    ctx.switchToHttp().getRequest().catalogActor,
);
