/** A card works until the last day of its expiry month. month is 1–12. */
export function isCardExpired(
  month: number,
  year: number,
  now: Date = new Date(),
): boolean {
  // Date.UTC takes a 0-based month, so `month` here is already the month after expiry.
  return now.getTime() >= Date.UTC(year, month, 1);
}
