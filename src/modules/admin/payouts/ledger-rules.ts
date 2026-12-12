import { PayoutStatus } from '@prisma/client';

/**
 * Seller account (seller_ledger_entries) rules. Pure functions, amounts in paise.
 * The ledger is append-only: balance = Σ credits − Σ debits. A credit can be paid out once its
 * eligible_at has passed (after the return window) or when it has none; debits count at once.
 */

export interface LedgerSums {
  /** Σ credits, all of them. */
  credits: number;
  /** Σ credits whose eligible_at is empty or already passed. */
  eligibleCredits: number;
  /** Σ debits, all of them (payouts included). */
  debits: number;
}

export interface LedgerSummary {
  /** What the platform owes the seller now (can be negative). */
  balance: number;
  /** What can be paid out now (never below 0). */
  payable: number;
  /** Credits still inside the return window. */
  onHold: number;
}

export function ledgerSummary(sums: LedgerSums): LedgerSummary {
  return {
    balance: sums.credits - sums.debits,
    payable: Math.max(0, sums.eligibleCredits - sums.debits),
    onHold: sums.credits - sums.eligibleCredits,
  };
}

/** Allowed payout moves: from these statuses only. */
export const PAYOUT_FROM: Record<
  'initiate' | 'paid' | 'failed' | 'hold' | 'release',
  PayoutStatus[]
> = {
  initiate: [PayoutStatus.PENDING],
  paid: [PayoutStatus.PENDING, PayoutStatus.PROCESSING],
  failed: [PayoutStatus.PENDING, PayoutStatus.PROCESSING, PayoutStatus.ON_HOLD],
  hold: [PayoutStatus.PENDING],
  release: [PayoutStatus.ON_HOLD],
};
