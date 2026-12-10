import { UserGender } from '@prisma/client';

/**
 * Customer input parsing, and the codes / formats CustomerResource sends back.
 */

/** Numeric gender codes kept for the customer app: 1 male, 2 female, 3 other. */
export const GENDER_CODE: Record<UserGender, number> = {
  MALE: 1,
  FEMALE: 2,
  OTHER: 3,
};
export const GENDER_LABEL: Record<UserGender, string> = {
  MALE: 'Male',
  FEMALE: 'Female',
  OTHER: 'Other',
};

const GENDER_INPUT: Record<string, UserGender> = {
  '1': UserGender.MALE,
  M: UserGender.MALE,
  MALE: UserGender.MALE,
  '2': UserGender.FEMALE,
  F: UserGender.FEMALE,
  FEMALE: UserGender.FEMALE,
  '3': UserGender.OTHER,
  O: UserGender.OTHER,
  OTHER: UserGender.OTHER,
};

/**
 * 1 / "1" / "male" / "M" → MALE. "" or null → null (clears the field).
 * Anything else is returned unchanged so validation rejects it.
 */
export function parseGenderInput({ value }: { value: unknown }): unknown {
  if (value === '' || value === null) return null;
  if (typeof value !== 'string' && typeof value !== 'number') return value;
  return GENDER_INPUT[String(value).trim().toUpperCase()] ?? value;
}

/**
 * DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD or separate day / month / year → a UTC date.
 * Returns undefined when nothing was sent, null to clear, or 'invalid'.
 */
export function parseDateOfBirth(input: {
  dateOfBirth?: string | null;
  date?: number;
  month?: number;
  year?: number;
}): Date | null | undefined | 'invalid' {
  let d: number, m: number, y: number;
  if (
    input.date !== undefined ||
    input.month !== undefined ||
    input.year !== undefined
  ) {
    if (
      input.date === undefined ||
      input.month === undefined ||
      input.year === undefined
    )
      return 'invalid';
    [d, m, y] = [input.date, input.month, input.year];
  } else if (input.dateOfBirth === undefined) {
    return undefined;
  } else if (input.dateOfBirth === null || input.dateOfBirth.trim() === '') {
    return null;
  } else {
    const text = input.dateOfBirth.trim();
    const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text);
    const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text);
    if (dmy) [d, m, y] = [+dmy[1], +dmy[2], +dmy[3]];
    else if (ymd) [y, m, d] = [+ymd[1], +ymd[2], +ymd[3]];
    else return 'invalid';
  }

  const date = new Date(Date.UTC(y, m - 1, d));
  const real =
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d;
  if (!real || y < 1900 || date.getTime() > Date.now()) return 'invalid';
  return date;
}

/**
 * Path of the customer's photo, relative to the API base URL (load it with the bearer token).
 * `v` changes with every new photo, so image caches pick up the new one: it is the date and
 * time in the file name ("users/photo/<userId>_<date>_<time>.<ext>"), so the URL does not
 * repeat the user ID. Older keys ("users/<userId>/photo/<uuid>.<ext>") give the uuid.
 */
export function profilePhotoPath(photoKey: string | null): string | null {
  if (!photoKey) return null;
  const name = (photoKey.split('/').pop() ?? '').split('.')[0];
  const separator = name.indexOf('_');
  const version = separator === -1 ? name : name.slice(separator + 1);
  return `/user/profile/me/photo?v=${version}`;
}

/** DD-MM-YYYY, the format the customer app shows and sends. */
export function formatDateOfBirth(dob: Date | null): string | null {
  if (!dob) return null;
  const d = String(dob.getUTCDate()).padStart(2, '0');
  const m = String(dob.getUTCMonth() + 1).padStart(2, '0');
  return `${d}-${m}-${dob.getUTCFullYear()}`;
}
