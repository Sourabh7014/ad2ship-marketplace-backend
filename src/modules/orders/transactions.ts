import { Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import type { PrismaService } from '@/database/prisma.service';

type Tx = Prisma.TransactionClient;

const ATTEMPTS = 3;
/** Serialization failure and deadlock: the database asks to run the transaction again. */
const RETRY_STATES = ['40001', '40P01'];

/**
 * Safe to run again: the database rolled everything back. Besides conflicts that is a generated
 * order number that was already taken, which the next attempt draws anew.
 */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2034') return true;
  if (error.code === 'P2010')
    return RETRY_STATES.includes(String(error.meta?.code));
  return (
    error.code === 'P2002' &&
    JSON.stringify(error.meta?.target ?? '').includes('_number')
  );
}

/** The database has no checkout tables or columns yet (its migration was not applied). */
export function isNotMigrated(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    ['P2021', 'P2022'].includes(error.code)
  );
}

const pause = (attempt: number) =>
  new Promise((done) =>
    setTimeout(done, 40 * 2 ** attempt + Math.random() * 60),
  );

/**
 * One transaction, run again at most twice when the database reports a conflict. Nothing in `work`
 * may reach outside the database (gateway, courier, messages): it can run more than once.
 */
export async function inTransaction<T>(
  prisma: PrismaService,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(work, {
        maxWait: 5_000,
        timeout: 20_000,
      });
    } catch (error) {
      if (isRetryable(error)) {
        if (attempt >= ATTEMPTS) throw new AppError('SERVICE_UNAVAILABLE');
        await pause(attempt);
        continue;
      }
      // No free connection, or it took too long: rolled back as well, the client may try again.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2028'
      )
        throw new AppError('SERVICE_UNAVAILABLE');
      throw error;
    }
  }
}
