import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { authFailure } from '@/common/auth/auth-errors';

/** Customer app (/user-api). Missing / expired / revoked token → a clear "please log in" message. */
@Injectable()
export class UserJwtAuthGuard extends AuthGuard('customer-jwt') {
  handleRequest<TUser>(err: unknown, user: TUser, info: unknown): TUser {
    if (err || !user) throw authFailure(err, info);
    return user;
  }
}
