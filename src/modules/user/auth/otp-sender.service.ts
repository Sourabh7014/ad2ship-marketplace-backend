import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OtpChannel } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { AppError } from '@/common/messages/app-error';

const DEV_OTP = '123456';

/**
 * Creates and delivers customer-app OTPs (login and mobile number change by SMS, email verification by email).
 * Development mode (OTP_DEV_MODE=true, or NODE_ENV is not "production" when OTP_DEV_MODE is unset):
 * the code is always 123456 and nothing is sent.
 * Otherwise codes are random and must really be delivered — no SMS or email provider is wired yet,
 * so sending fails loudly instead of pretending a code was sent.
 */
@Injectable()
export class OtpSender {
  private readonly logger = new Logger(OtpSender.name);
  readonly devMode: boolean;

  constructor(config: ConfigService) {
    const flag = config.get<string>('OTP_DEV_MODE');
    this.devMode =
      flag !== undefined && flag !== ''
        ? flag === 'true'
        : config.get<string>('NODE_ENV') !== 'production';
    if (this.devMode)
      this.logger.warn(
        'OTP development mode is ON: every customer and admin OTP is 123456. Never enable this in production.',
      );
  }

  newCode(): string {
    return this.devMode ? DEV_OTP : randomInt(100000, 1000000).toString();
  }

  /** destination: a 10-digit phone for SMS / WhatsApp, an email address for EMAIL. */
  async deliver(
    channel: OtpChannel,
    destination: string,
    code: string,
  ): Promise<void> {
    if (this.devMode) return;
    // TODO: plug in the providers here — SMS / WhatsApp (DLT-approved template) and email.
    void destination;
    void code;
    this.logger.error(
      `No ${channel === OtpChannel.EMAIL ? 'email' : 'SMS'} provider configured — cannot deliver an OTP.`,
    );
    throw new AppError('OTP_DELIVERY_UNAVAILABLE');
  }
}
