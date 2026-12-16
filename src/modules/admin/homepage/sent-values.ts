/** Only the fields that were sent; empty text clears the value. */
export const sentValues = <T extends object>(dto: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(dto)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, v === '' ? null : v]),
  ) as Partial<T>;
