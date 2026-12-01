import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { authFailure } from '@/common/auth/auth-errors';

@Injectable()
export class SellerJwtAuthGuard extends AuthGuard('seller-jwt') {
  /** Missing / expired / tampered token → a clear "please log in" message instead of a bare 401. */
  handleRequest<TUser>(err: unknown, user: TUser, info: unknown): TUser {
    if (err || !user) throw authFailure(err, info);
    return user;
  }
}
