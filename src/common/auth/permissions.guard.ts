import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import { AppError } from '@/common/messages/app-error';

const PERMISSIONS_KEY = 'required_permissions';

/** Route needs ALL of these permission codes (seed: admin_permissions / seller_permissions). */
export const RequirePermissions = (...permissions: string[]) =>
  applyDecorators(
    SetMetadata(PERMISSIONS_KEY, permissions),
    ApiForbiddenResponse({
      description: 'Required permissions: ' + permissions.join(', '),
    }),
  );

/**
 * Runs after a JWT guard: the JWT strategies put `permissions: string[]` on request.user.
 * Usage: @UseGuards(SellerJwtAuthGuard, PermissionsGuard) @RequirePermissions('seller.kyc.manage')
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[] | undefined>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;

    const granted: string[] =
      context.switchToHttp().getRequest().user?.permissions ?? [];
    const missing = required.filter((code) => !granted.includes(code));
    if (missing.length) {
      // The message stays human; the exact permission goes in details for admins / support.
      throw new AppError('FORBIDDEN', {
        details: { missingPermissions: missing },
      });
    }
    return true;
  }
}
