import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { isObservable, lastValueFrom } from 'rxjs';
import {
  AuthenticatedAdminUser,
  AuthenticatedSellerUser,
} from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { AdminJwtAuthGuard } from '@/modules/admin/auth/admin-jwt.strategy';
import { SellerJwtAuthGuard } from '@/modules/seller/auth/jwt-auth.guard';
import {
  adminCatalogActor,
  bearerToken,
  CatalogActor,
  CatalogRole,
  claimedRole,
  sellerCatalogActor,
} from './catalog-role';
import { IS_PUBLIC_KEY, ROLE_GRANTS_KEY, RoleGrants } from './roles.decorator';

type CatalogRequest = Request & {
  user?: { permissions?: string[] };
  catalogActor?: CatalogActor;
};

/**
 * One guard for the catalog routes, which sellers, admins and shoppers share:
 * 1. @Public() → through, no token read.
 * 2. @Roles() → the token's audience picks the seller or admin JWT strategy, which verifies it
 *    exactly as on /seller and /admin (signature, session, account still active) → 401 if not.
 * 3. The role must be one the route lists, and the login must hold that role's permission → 403.
 * The decorator nearest to the handler wins; a route with neither is closed.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly verifiers: Record<Exclude<CatalogRole, 'USER'>, CanActivate>;

  constructor(
    private readonly reflector: Reflector,
    sellerJwt: SellerJwtAuthGuard,
    adminJwt: AdminJwtAuthGuard,
  ) {
    this.verifiers = { SELLER: sellerJwt, ADMIN: adminJwt };
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    for (const target of [ctx.getHandler(), ctx.getClass()]) {
      const grants = this.reflector.get<RoleGrants | undefined>(
        ROLE_GRANTS_KEY,
        target,
      );
      if (grants) return this.authorize(ctx, grants);
      if (this.reflector.get<boolean | undefined>(IS_PUBLIC_KEY, target))
        return true;
    }
    throw new AppError('FORBIDDEN');
  }

  private async authorize(
    ctx: ExecutionContext,
    grants: RoleGrants,
  ): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<CatalogRequest>();
    const token = bearerToken(req);
    if (!token) throw new AppError('AUTH_REQUIRED');
    const role = claimedRole(token);
    if (!role) throw new AppError('SESSION_INVALID');
    // Shoppers only use the public catalog routes.
    if (role === CatalogRole.USER) throw new AppError('FORBIDDEN');

    // Verify before judging the role, so an expired token answers 401 rather than 403.
    // The JWT guards throw AppError (401) themselves; `false` is only a fallback.
    const verified = this.verifiers[role].canActivate(ctx);
    const ok = isObservable(verified)
      ? await lastValueFrom(verified)
      : await verified;
    if (!ok) throw new AppError('AUTH_REQUIRED');

    const permission = grants[role];
    if (!permission) throw new AppError('FORBIDDEN');
    if (!(req.user?.permissions ?? []).includes(permission))
      throw new AppError('FORBIDDEN', {
        details: { missingPermissions: [permission] },
      });

    req.catalogActor =
      role === CatalogRole.SELLER
        ? sellerCatalogActor(req.user as unknown as AuthenticatedSellerUser)
        : adminCatalogActor(req.user as unknown as AuthenticatedAdminUser);
    return true;
  }
}
