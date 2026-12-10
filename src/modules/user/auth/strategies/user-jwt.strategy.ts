import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { Strategy } from 'passport-jwt';
import {
  AuthenticatedCustomer,
  CUSTOMER_JWT_AUDIENCE,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import {
  CustomerJwtPayload,
  UserSessionService,
  extractBearer,
} from '../user-session.service';

/**
 * Customer-app tokens only (audience "ad2ship-customer"), from the Bearer header only.
 * The session checks are UserSessionService's, shared with the OTP routes.
 */
@Injectable()
export class UserJwtStrategy extends PassportStrategy(
  Strategy,
  'customer-jwt',
) {
  constructor(
    config: ConfigService,
    private readonly sessions: UserSessionService,
  ) {
    super({
      jwtFromRequest: extractBearer,
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      audience: CUSTOMER_JWT_AUDIENCE,
      issuer: JWT_ISSUER,
      passReqToCallback: true,
    });
  }

  validate(
    req: Request,
    payload: CustomerJwtPayload,
  ): Promise<AuthenticatedCustomer> {
    return this.sessions.resolve(payload, extractBearer(req));
  }
}
