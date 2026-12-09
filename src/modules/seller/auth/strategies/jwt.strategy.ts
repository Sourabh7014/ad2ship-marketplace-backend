import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { SellerAccountStatus, UserStatus } from '@prisma/client';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '@/database/prisma.service';
import {
  AuthenticatedSellerUser,
  JWT_ISSUER,
  SELLER_JWT_AUDIENCE,
} from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { isUuid } from '@/common/utils/ids';
import { sellerMemberInclude, toSellerPrincipal } from '../seller-principal';

export interface JwtPayload {
  /** seller_users.id */
  sub: string;
  email: string;
  sellerId?: string;
  role?: string;
}

/**
 * Seller-panel tokens only (audience "ad2ship-seller"). Bearer header only — no cookie
 * fallback, so a cross-site request can never ride on a browser cookie.
 * Re-checks the DB on every request: suspending a user / seller takes effect immediately.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'seller-jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      audience: SELLER_JWT_AUDIENCE,
      issuer: JWT_ISSUER,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedSellerUser> {
    if (!isUuid(payload?.sub)) throw new AppError('SESSION_INVALID');

    const member = await this.prisma.sellerUser.findUnique({
      where: { id: payload.sub },
      include: sellerMemberInclude,
    });
    if (!member) throw new AppError('NOT_A_SELLER_LOGIN');

    const { seller } = member;
    if (
      member.softDelete ||
      member.deletedAt ||
      member.status !== UserStatus.ACTIVE
    ) {
      throw new AppError('ACCOUNT_INACTIVE');
    }
    if (seller.deletedAt) throw new AppError('SELLER_CLOSED');
    if (seller.accountStatus !== SellerAccountStatus.ACTIVE)
      throw new AppError('SELLER_SUSPENDED');

    return toSellerPrincipal(member);
  }
}
