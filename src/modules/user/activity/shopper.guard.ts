import {
  ExecutionContext,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { isUuid } from '@/common/utils/ids';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';

/** Made up by the app or the website once per device (a random UUID) and sent on every request. */
export const VISITOR_HEADER = 'X-Visitor-Id';

/** Who is looking: a customer, a guest's device, both (a customer on a known device) or neither. */
export interface Shopper {
  userId: string | null;
  visitorId: string | null;
}

type ShopperRequest = Request & {
  user?: AuthenticatedCustomer;
  shopper?: Shopper;
};

/**
 * For routes that guests use as well. No token: a guest. A token that is sent has to be valid, as
 * everywhere else, so an expired login is noticed instead of quietly becoming a guest.
 */
@Injectable()
export class ShopperGuard extends UserJwtAuthGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ShopperRequest>();
    const visitorId = req.get(VISITOR_HEADER)?.trim().toLowerCase() || null;
    if (visitorId && !isUuid(visitorId))
      throw new AppError('VISITOR_ID_INVALID');
    if (req.headers.authorization) await super.canActivate(context);
    req.shopper = { userId: req.user?.id ?? null, visitorId };
    return true;
  }
}

export const CurrentShopper = createParamDecorator(
  (_: unknown, context: ExecutionContext): Shopper =>
    context.switchToHttp().getRequest<ShopperRequest>().shopper!,
);

/** Counts a customer's requests by account and a guest's by IP address. Put it after ShopperGuard. */
@Injectable()
export class ViewThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: ShopperRequest): Promise<string> {
    return req.shopper?.userId ?? req.ip ?? 'unknown';
  }
}
