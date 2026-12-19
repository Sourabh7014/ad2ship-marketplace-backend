import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';

/** Unknown codes a shopper may type before they have to wait. */
export const MAX_UNKNOWN_CODES = 10;
const WINDOW_MINUTES = 15;

/**
 * Stops guessing of coupon codes. Counted per customer in the database, so it holds over every
 * server; only a number is kept, not the codes. A code that exists never counts, whatever the
 * reason it does not apply.
 */
@Injectable()
export class CouponAttemptsService {
  constructor(private readonly prisma: PrismaService) {}

  async assertAllowed(userId: string, now = new Date()): Promise<void> {
    const row = await this.prisma.couponAttempt.findUnique({
      where: { userId },
    });
    if (
      row &&
      row.failures >= MAX_UNKNOWN_CODES &&
      now.getTime() < row.windowStart.getTime() + WINDOW_MINUTES * 60_000
    )
      throw new AppError('TOO_MANY_REQUESTS');
  }

  /** One statement, so many wrong codes at once all count. */
  async unknownCode(userId: string): Promise<void> {
    const utcNow = Prisma.sql`(now() AT TIME ZONE 'UTC')`;
    const over = Prisma.sql`coupon_attempts.window_start <= ${utcNow} - ${WINDOW_MINUTES}::int * interval '1 minute'`;
    await this.prisma.$executeRaw`
      INSERT INTO coupon_attempts (user_id, failures, window_start)
      VALUES (${userId}::uuid, 1, ${utcNow})
      ON CONFLICT (user_id) DO UPDATE SET
        failures = CASE WHEN ${over} THEN 1
                        ELSE LEAST(coupon_attempts.failures + 1, 1000) END,
        window_start = CASE WHEN ${over} THEN ${utcNow}
                            ELSE coupon_attempts.window_start END`;
  }
}
