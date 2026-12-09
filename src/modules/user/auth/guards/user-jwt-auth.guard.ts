import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { authFailure } from '@/common/auth/auth-errors';

/** User app (/user). Missing / expired / revoked token → a clear "please log in" message. */
@Injectable()
export class UserJwtAuthGuard extends AuthGuard('user-jwt') {
  handleRequest<TUser>(err: unknown, user: TUser, info: unknown): TUser {
    if (err || !user) throw authFailure(err, info);
    return user;
  }
}
