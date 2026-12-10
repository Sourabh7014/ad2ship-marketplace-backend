import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OtpChannel, OtpPurpose, Prisma, User } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { JWT_ISSUER } from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { MessageResult } from '@/common/utils/response-builder';
import { CUSTOMER_COUNTRY_CODE } from '../customer.resource';
import { findCustomerProfile } from '../customer.query';
import { OTP_TTL_SECONDS, UserOtpService } from './otp.service';

/** Its own audience, so a change token never passes as a login token, nor a login token as this. */
const MOBILE_CHANGE_AUDIENCE = 'ad2ship-customer-mobile-change';
export const MOBILE_CHANGE_TTL_SECONDS = 15 * 60;

export interface EmailOtpSent {
  email: string;
  expiresInSeconds: number;
}

export interface MobileOtpSent {
  phone: string;
  expiresInSeconds: number;
}

export interface MobileChangeTicket {
  changeToken: string;
  expiresInSeconds: number;
}

interface MobileChangeClaims {
  sub?: string;
  phone?: string;
}

/**
 * The logged-in OTP methods of POST auth/send-otp and auth/verify-otp.
 *
 * EMAIL: verifies the email saved on the profile (PATCH profile/me sets it).
 * MOBILE then NEW_MOBILE: changing the mobile number. MOBILE proves the current number and
 * returns a 15-minute changeToken; NEW_MOBILE proves the new number and saves it. The token
 * names the customer and their current number, so it is useless on another account and stops
 * working once the number has changed.
 */
@Injectable()
export class UserContactService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: UserOtpService,
    private readonly jwt: JwtService,
  ) {}

  // ------------------------------------------------------------------ EMAIL

  async sendEmailOtp(userId: string): Promise<MessageResult<EmailOtpSent>> {
    const email = await this.unverifiedEmail(userId);
    await this.otp.issue(OtpChannel.EMAIL, {
      destination: email,
      purpose: OtpPurpose.EMAIL_VERIFY,
    });
    return {
      message: successText('EMAIL_OTP_SENT', { email }),
      data: { email, expiresInSeconds: OTP_TTL_SECONDS },
    };
  }

  async verifyEmail(userId: string, code: string) {
    const email = await this.unverifiedEmail(userId);
    await this.otp.verify(
      { destination: email, purpose: OtpPurpose.EMAIL_VERIFY },
      code,
    );
    // Only the address the code was sent to is marked verified, even if the profile changed meanwhile.
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, email, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    if (count === 0) throw new AppError('STATUS_CHANGED');
    return {
      message: successText('EMAIL_VERIFIED'),
      data: await findCustomerProfile(this.prisma, userId),
    };
  }

  // ----------------------------------------------------------------- MOBILE

  /** OTP to the current number. */
  async sendCurrentMobileOtp(
    userId: string,
  ): Promise<MessageResult<MobileOtpSent>> {
    const { phone } = await this.activeUser(userId);
    return this.sendMobileOtp(phone);
  }

  /** The current number's OTP → the change token NEW_MOBILE needs. */
  async verifyCurrentMobile(
    userId: string,
    code: string,
  ): Promise<MessageResult<MobileChangeTicket>> {
    const { id, phone } = await this.activeUser(userId);
    await this.otp.verify(
      { destination: phone, purpose: OtpPurpose.PHONE_VERIFY },
      code,
    );
    const changeToken = this.jwt.sign(
      { sub: id, phone },
      {
        audience: MOBILE_CHANGE_AUDIENCE,
        expiresIn: MOBILE_CHANGE_TTL_SECONDS,
      },
    );
    return {
      message: successText('MOBILE_VERIFIED'),
      data: { changeToken, expiresInSeconds: MOBILE_CHANGE_TTL_SECONDS },
    };
  }

  // ------------------------------------------------------------- NEW_MOBILE

  /** OTP to the new number. */
  async sendNewMobileOtp(
    userId: string,
    newPhone: string,
    changeToken: string,
  ): Promise<MessageResult<MobileOtpSent>> {
    const user = await this.activeUser(userId);
    this.checkChangeToken(changeToken, user);
    await this.assertNumberAvailable(user, newPhone);
    return this.sendMobileOtp(newPhone);
  }

  /** The new number's OTP → the number is changed, and counts as verified. */
  async changeMobile(
    userId: string,
    newPhone: string,
    code: string,
    changeToken: string,
  ) {
    const user = await this.activeUser(userId);
    this.checkChangeToken(changeToken, user);
    await this.assertNumberAvailable(user, newPhone);
    await this.otp.verify(
      { destination: newPhone, purpose: OtpPurpose.PHONE_VERIFY },
      code,
    );

    let count: number;
    try {
      ({ count } = await this.prisma.user.updateMany({
        where: { id: user.id, phone: user.phone },
        data: { phone: newPhone, phoneVerifiedAt: new Date() },
      }));
    } catch (err) {
      // The number was registered between the check above and this update.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      )
        throw new AppError('CUSTOMER_PHONE_IN_USE', { field: 'phone' });
      throw err;
    }
    // The number was changed by another request in the meantime.
    if (count === 0)
      throw new AppError('PHONE_CHANGE_EXPIRED', { field: 'changeToken' });
    return {
      message: successText('MOBILE_NUMBER_CHANGED'),
      data: await findCustomerProfile(this.prisma, userId),
    };
  }

  // -------------------------------------------------------------------------

  private async sendMobileOtp(
    phone: string,
  ): Promise<MessageResult<MobileOtpSent>> {
    await this.otp.issue(OtpChannel.SMS, {
      destination: phone,
      purpose: OtpPurpose.PHONE_VERIFY,
    });
    return {
      message: successText('OTP_SENT', {
        phone: `${CUSTOMER_COUNTRY_CODE} ${phone}`,
      }),
      data: { phone, expiresInSeconds: OTP_TTL_SECONDS },
    };
  }

  private async activeUser(userId: string): Promise<User> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
    });
    if (!user) throw new AppError('SESSION_INVALID');
    return user;
  }

  private async unverifiedEmail(userId: string): Promise<string> {
    const user = await this.activeUser(userId);
    if (!user.email) throw new AppError('EMAIL_NOT_ADDED', { field: 'email' });
    if (user.emailVerifiedAt)
      throw new AppError('EMAIL_ALREADY_VERIFIED', { field: 'email' });
    return user.email;
  }

  /** Valid only for this customer, before it expires, and while their number is the one they verified. */
  private checkChangeToken(token: string, user: User): void {
    let claims: MobileChangeClaims;
    try {
      claims = this.jwt.verify<MobileChangeClaims>(token, {
        audience: MOBILE_CHANGE_AUDIENCE,
        issuer: JWT_ISSUER,
      });
    } catch {
      throw new AppError('PHONE_CHANGE_EXPIRED', { field: 'changeToken' });
    }
    if (claims.sub !== user.id || claims.phone !== user.phone)
      throw new AppError('PHONE_CHANGE_EXPIRED', { field: 'changeToken' });
  }

  private async assertNumberAvailable(user: User, phone: string) {
    if (phone === user.phone)
      throw new AppError('PHONE_UNCHANGED', { field: 'phone' });
    const taken = await this.prisma.user.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (taken) throw new AppError('CUSTOMER_PHONE_IN_USE', { field: 'phone' });
  }
}
