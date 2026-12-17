import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDate,
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import { lowerFirst } from '@/common/messages/labels';
import { UUID_REGEX, toUpperEnumInput } from '@/common/utils/ids';
import {
  IFSC_REGEX,
  PAN_REGEX,
  PINCODE_REGEX,
  TIME_HHMM_REGEX,
  isKnownStateCode,
  normalizeIndianMobile,
} from '@/common/utils/india';

/**
 * Field decorators with friendly, consistent validation messages.
 * DTOs use these instead of raw class-validator decorators, so people see
 * "Enter a valid 6-digit pincode." — never "pincode must match /^[1-9][0-9]{5}$/ regular expression".
 * The first argument is the label shown in messages ("Legal business name is required.").
 */

interface FieldOptions {
  optional?: boolean;
  /** Keep an explicit `null` (an edit that clears the value) instead of treating it as "not sent". */
  nullable?: boolean;
}

/** Ids are UUIDs, normalised to lower case so they compare equal to the ones Postgres returns. */
const toIdString = (v: unknown) => String(v).trim().toLowerCase();

const presence = (label: string, optional?: boolean) =>
  optional ? IsOptional() : IsNotEmpty({ message: `${label} is required.` });

const trimmed = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

const numeric = (nullable?: boolean) =>
  Transform(({ value }) => {
    if (value === null && nullable) return null;
    if (value === '' || value === null || value === undefined) return undefined;
    return typeof value === 'string' || typeof value === 'number'
      ? Number(value)
      : value;
  });

const compactUpper = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value,
  );

function rangeMessage(label: string, min?: number, max?: number): string {
  if (min !== undefined && max !== undefined)
    return `${label} must be between ${min} and ${max}.`;
  if (min !== undefined) return `${label} must be at least ${min}.`;
  return `${label} can be at most ${max}.`;
}

export function TextField(
  label: string,
  max: number,
  opts: FieldOptions & { min?: number } = {},
) {
  return applyDecorators(
    ApiProperty({
      type: String,
      minLength: opts.min,
      maxLength: max,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    trimmed(),
    presence(label, opts.optional),
    IsString({ message: `${label} must be text.` }),
    MaxLength(max, { message: `${label} can be at most ${max} characters.` }),
    ...(opts.min
      ? [
          MinLength(opts.min, {
            message: `${label} must be at least ${opts.min} characters.`,
          }),
        ]
      : []),
  );
}

/** Passwords are never trimmed. bcrypt only uses the first 72 bytes, hence the cap. */
export function PasswordField(label: string, opts: { min?: number } = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'password',
      writeOnly: true,
      minLength: opts.min,
      maxLength: 72,
    }),
    IsNotEmpty({ message: `${label} is required.` }),
    IsString({ message: `${label} must be text.` }),
    ...(opts.min
      ? [
          MinLength(opts.min, {
            message: `${label} must be at least ${opts.min} characters long.`,
          }),
        ]
      : []),
    MaxLength(72, { message: `${label} can be at most 72 characters long.` }),
  );
}

export function EmailField(label = 'Email address', opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'email',
      maxLength: 160,
      example: 'name@example.com',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(({ value }) =>
      typeof value === 'string' ? value.trim().toLowerCase() : value,
    ),
    presence(label, opts.optional),
    IsEmail({}, { message: 'Enter a valid email address.' }),
    MaxLength(160, { message: `${label} can be at most 160 characters.` }),
  );
}

/** Accepts "+91 98765 43210", "09876543210", 9876543210 — stores the 10 digits. */
export function MobileField(label = 'Mobile number', opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      pattern: '^[6-9][0-9]{9}$',
      example: '9876543210',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(({ value }) => {
      const raw = typeof value === 'number' ? String(value) : value;
      return typeof raw === 'string'
        ? (normalizeIndianMobile(raw) ?? raw.trim())
        : raw;
    }),
    presence(label, opts.optional),
    Matches(/^[6-9][0-9]{9}$/, {
      message: `Enter a valid 10-digit ${lowerFirst(label)}.`,
    }),
  );
}

/** A 6-digit one-time code, sent as text or a number. */
export function OtpField() {
  return applyDecorators(
    ApiProperty({
      type: String,
      pattern: '^[0-9]{6}$',
      writeOnly: true,
      description: 'Six-digit one-time code.',
    }),
    Transform(({ value }) =>
      typeof value === 'number' ? String(value) : value?.toString().trim(),
    ),
    IsNotEmpty({ message: 'OTP is required.' }),
    Matches(/^[0-9]{6}$/, { message: 'Enter the 6-digit OTP.' }),
  );
}

export function PincodeField(opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      pattern: PINCODE_REGEX.source,
      example: '110001',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(({ value }) =>
      typeof value === 'number'
        ? String(value)
        : typeof value === 'string'
          ? value.trim()
          : value,
    ),
    presence('Pincode', opts.optional),
    Matches(PINCODE_REGEX, { message: 'Enter a valid 6-digit pincode.' }),
  );
}

export function PanField(opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      pattern: PAN_REGEX.source,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    compactUpper(),
    presence('PAN', opts.optional),
    Matches(PAN_REGEX, {
      message: 'Enter a valid PAN, for example ABCDE1234F.',
    }),
  );
}

export function IfscField() {
  return applyDecorators(
    ApiProperty({ type: String, pattern: IFSC_REGEX.source }),
    compactUpper(),
    IsNotEmpty({ message: 'IFSC code is required.' }),
    Matches(IFSC_REGEX, {
      message: 'Enter a valid IFSC code, for example HDFC0001234.',
    }),
  );
}

export function AccountNumberField() {
  return applyDecorators(
    ApiProperty({ type: String, pattern: '^[0-9]{9,18}$', writeOnly: true }),
    Transform(({ value }) =>
      typeof value === 'number'
        ? String(value)
        : typeof value === 'string'
          ? value.replace(/[\s-]/g, '')
          : value,
    ),
    IsNotEmpty({ message: 'Account number is required.' }),
    Matches(/^[0-9]{9,18}$/, {
      message: 'Enter a valid bank account number (9 to 18 digits).',
    }),
  );
}

/** Codes such as GSTIN or enrolment ID: spaces removed and upper-cased; detailed checks run in the service. */
export function CodeField(label: string, max: number, opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      maxLength: max,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    compactUpper(),
    presence(label, opts.optional),
    IsString({ message: `${label} must be text.` }),
    MaxLength(max, { message: `${label} can be at most ${max} characters.` }),
  );
}

/** Enum input in any case / spacing: "sole proprietorship" → "SOLE_PROPRIETORSHIP". */
export function EnumField(
  enumObject: object,
  label: string,
  opts: FieldOptions = {},
) {
  return applyDecorators(
    ApiProperty({
      enum: Object.values(enumObject),
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(toUpperEnumInput),
    presence(label, opts.optional),
    IsEnum(enumObject, { message: `Select a valid ${lowerFirst(label)}.` }),
  );
}

/** A list of whole numbers in a body, always optional. [] is accepted. */
export function IntListField(
  pluralLabel: string,
  opts: { min: number; max: number; maxItems: number },
) {
  const message = `${pluralLabel} must be whole numbers between ${opts.min} and ${opts.max}.`;
  return applyDecorators(
    ApiProperty({
      type: 'array',
      required: false,
      maxItems: opts.maxItems,
      items: { type: 'integer', minimum: opts.min, maximum: opts.max },
    }),
    IsOptional(),
    IsArray({ message: `${pluralLabel} must be a list.` }),
    ArrayMaxSize(opts.maxItems, {
      message: `You can send up to ${opts.maxItems} ${lowerFirst(pluralLabel)}.`,
    }),
    IsInt({ each: true, message }),
    Min(opts.min, { each: true, message }),
    Max(opts.max, { each: true, message }),
  );
}

/** A list of enum values in a body, always optional. [] is accepted: it clears the list. */
export function EnumListField(enumObject: object, pluralLabel: string) {
  const values = Object.values(enumObject) as string[];
  return applyDecorators(
    ApiProperty({
      enum: values,
      isArray: true,
      required: false,
      maxItems: values.length,
    }),
    Transform(({ value }) =>
      Array.isArray(value)
        ? [...new Set(value.map((v) => toUpperEnumInput({ value: v })))]
        : value,
    ),
    IsOptional(),
    IsArray({ message: `${pluralLabel} must be a list.` }),
    IsIn(values, {
      each: true,
      message: `Some of the selected ${lowerFirst(pluralLabel)} are not valid.`,
    }),
  );
}

export function ChoiceField(
  values: readonly string[],
  label: string,
  opts: FieldOptions = {},
) {
  return applyDecorators(
    ApiProperty({
      enum: [...values],
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(toUpperEnumInput),
    presence(label, opts.optional),
    IsIn([...values], { message: `Select a valid ${lowerFirst(label)}.` }),
  );
}

export function IdField(label: string, opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'uuid',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(({ value }) =>
      value === null && opts.nullable
        ? null
        : value === undefined || value === null || value === ''
          ? undefined
          : toIdString(value),
    ),
    presence(label, opts.optional),
    Matches(UUID_REGEX, {
      message: `The selected ${lowerFirst(label)} is not valid.`,
    }),
  );
}

/** `optional`: the list may be left out. An empty one is refused unless `allowEmpty` (it clears the list). */
export function IdListField(
  pluralLabel: string,
  singularLabel: string,
  max: number,
  opts: { optional?: boolean; allowEmpty?: boolean } = {},
) {
  return applyDecorators(
    ...(opts.optional ? [IsOptional()] : []),
    ApiProperty({
      type: 'array',
      ...(opts.optional ? { required: false } : {}),
      minItems: opts.allowEmpty ? 0 : 1,
      maxItems: max,
      items: { type: 'string', format: 'uuid' },
    }),
    Transform(({ value }) =>
      Array.isArray(value) ? value.map(toIdString) : value,
    ),
    IsArray({ message: `${pluralLabel} must be a list.` }),
    ...(opts.allowEmpty
      ? []
      : [
          ArrayNotEmpty({
            message: `Select at least one ${lowerFirst(singularLabel)}.`,
          }),
        ]),
    ArrayMaxSize(max, {
      message: `You can select up to ${max} ${lowerFirst(pluralLabel)}.`,
    }),
    Matches(UUID_REGEX, {
      each: true,
      message: `Some of the selected ${lowerFirst(pluralLabel)} are not valid.`,
    }),
  );
}

export function PincodeListField(max: number) {
  return applyDecorators(
    ApiProperty({
      type: 'array',
      minItems: 1,
      maxItems: max,
      items: { type: 'string', pattern: PINCODE_REGEX.source },
    }),
    Transform(({ value }) =>
      Array.isArray(value) ? value.map((v) => String(v).trim()) : value,
    ),
    IsArray({ message: 'Pincodes must be a list.' }),
    ArrayNotEmpty({ message: 'Add at least one pincode.' }),
    ArrayMaxSize(max, {
      message: `You can add up to ${max} pincodes at a time.`,
    }),
    Matches(PINCODE_REGEX, {
      each: true,
      message: 'Every pincode must be a valid 6-digit pincode.',
    }),
  );
}

export function TimeField(label: string, opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      pattern: TIME_HHMM_REGEX.source,
      example: '14:00',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    trimmed(),
    presence(label, opts.optional),
    Matches(TIME_HHMM_REGEX, {
      message: `${label} must be a 24-hour time, for example 14:00.`,
    }),
  );
}

export function IntField(
  label: string,
  opts: FieldOptions & { min?: number; max?: number } = {},
) {
  const range = rangeMessage(label, opts.min, opts.max);
  return applyDecorators(
    ApiProperty({
      type: 'integer',
      minimum: opts.min,
      maximum: opts.max,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    numeric(opts.nullable),
    presence(label, opts.optional),
    IsInt({ message: `${label} must be a whole number.` }),
    ...(opts.min !== undefined ? [Min(opts.min, { message: range })] : []),
    ...(opts.max !== undefined ? [Max(opts.max, { message: range })] : []),
  );
}

export function CoordinateField(
  kind: 'Latitude' | 'Longitude',
  opts: FieldOptions = {},
) {
  const limit = kind === 'Latitude' ? 90 : 180;
  const range = `${kind} must be between -${limit} and ${limit}.`;
  return applyDecorators(
    ApiProperty({
      type: Number,
      minimum: -limit,
      maximum: limit,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    numeric(),
    presence(kind, opts.optional),
    IsNumber(
      { allowNaN: false, allowInfinity: false },
      { message: `${kind} must be a number.` },
    ),
    Min(-limit, { message: range }),
    Max(limit, { message: range }),
  );
}

export function BooleanField(label: string, opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: Boolean,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    presence(label, opts.optional),
    IsBoolean({ message: `${label} must be true or false.` }),
  );
}

/** true / false in a query string ("?inStock=true"), where every value arrives as text. */
export function FlagField(label: string, opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({ type: Boolean, required: !opts.optional }),
    Transform(({ value }) => {
      if (value === '' || value === null) return undefined;
      const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
      if (text === 'true' || text === '1') return true;
      if (text === 'false' || text === '0') return false;
      return value;
    }),
    presence(label, opts.optional),
    IsBoolean({ message: `${label} must be true or false.` }),
  );
}

/** A moment with its time zone, e.g. "2026-12-25T10:00:00+05:30". Reads as a Date. */
export function DateTimeField(label: string, opts: FieldOptions = {}) {
  const message = `${label} must be a date and time, for example 2026-12-25T10:00:00+05:30.`;
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'date-time',
      example: '2026-12-25T10:00:00+05:30',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(({ value }) => {
      if (value === null) return opts.nullable ? null : undefined;
      if (value === undefined || value === '') return undefined;
      return typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(
          value.trim(),
        )
        ? new Date(value.trim())
        : new Date(NaN);
    }),
    presence(label, opts.optional),
    IsDate({ message }),
  );
}

export function DateField(label: string, opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'date',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    trimmed(),
    presence(label, opts.optional),
    IsDateString(
      {},
      { message: `${label} must be a valid date, for example 2027-03-31.` },
    ),
  );
}

/** 2-digit GST state code ("08" = Rajasthan). */
export function StateCodeField(opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: String,
      pattern: '^[0-9]{2}$',
      example: '08',
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(({ value }) =>
      typeof value === 'number'
        ? String(value).padStart(2, '0')
        : typeof value === 'string'
          ? value.trim()
          : value,
    ),
    presence('State', opts.optional),
    ValidateBy(
      {
        name: 'isGstStateCode',
        validator: {
          validate: (v: unknown) =>
            typeof v === 'string' && isKnownStateCode(v),
        },
      },
      { message: 'Select a valid state.' },
    ),
  );
}

export function WeekdaysField() {
  const message =
    'Weekly off days must be numbers from 0 (Sunday) to 6 (Saturday).';
  return applyDecorators(
    ApiProperty({
      type: 'array',
      required: false,
      maxItems: 7,
      items: { type: 'integer', minimum: 0, maximum: 6 },
    }),
    IsOptional(),
    IsArray({ message }),
    ArrayMaxSize(7, { message }),
    IsInt({ each: true, message }),
    Min(0, { each: true, message }),
    Max(6, { each: true, message }),
  );
}

export function NestedField(
  type: () => new () => object,
  label: string,
  opts: FieldOptions = {},
) {
  return applyDecorators(
    ApiProperty({
      type: () => type(),
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    presence(label, opts.optional),
    ValidateNested({ message: `${label} is not valid.` }),
    Type(type),
  );
}

/** A list of nested objects, each validated with its own DTO. */
export function NestedListField(
  type: () => new () => object,
  label: string,
  max: number,
  opts: FieldOptions = {},
) {
  return applyDecorators(
    ApiProperty({
      type: () => type(),
      isArray: true,
      minItems: 1,
      maxItems: max,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    presence(label, opts.optional),
    IsArray({ message: `${label} must be a list.` }),
    ArrayNotEmpty({
      message: `Add at least one item to ${lowerFirst(label)}.`,
    }),
    ArrayMaxSize(max, {
      message: `You can send up to ${max} items in ${lowerFirst(label)} at a time.`,
    }),
    ValidateNested({ each: true, message: `${label} is not valid.` }),
    Type(type),
  );
}

/**
 * A decimal number such as a price: "499", 499.5 and "1,299.00" are all accepted.
 * `decimals` caps the digits after the point (2 for rupees and paise).
 */
export function DecimalField(
  label: string,
  opts: FieldOptions & { min?: number; max?: number; decimals?: number } = {},
) {
  const range = rangeMessage(label, opts.min, opts.max);
  return applyDecorators(
    ApiProperty({
      type: Number,
      minimum: opts.min,
      maximum: opts.max,
      multipleOf: 10 ** -(opts.decimals ?? 2),
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    Transform(({ value }) => {
      if (value === null && opts.nullable) return null;
      if (value === '' || value === null || value === undefined)
        return undefined;
      if (typeof value === 'string') return Number(value.replace(/,/g, ''));
      return value;
    }),
    presence(label, opts.optional),
    IsNumber(
      {
        allowNaN: false,
        allowInfinity: false,
        maxDecimalPlaces: opts.decimals ?? 2,
      },
      {
        message: `${label} must be a number with at most ${opts.decimals ?? 2} digits after the decimal point.`,
      },
    ),
    ...(opts.min !== undefined ? [Min(opts.min, { message: range })] : []),
    ...(opts.max !== undefined ? [Max(opts.max, { message: range })] : []),
  );
}

/** A JSON object (not a list), e.g. product attributes `{ "fabric": "Cotton" }`. Content is checked in the service. */
export function ObjectField(label: string, opts: FieldOptions = {}) {
  return applyDecorators(
    ApiProperty({
      type: Object,
      required: !opts.optional,
      nullable: opts.nullable,
    }),
    presence(label, opts.optional),
    IsObject({ message: `${label} must be an object of names and values.` }),
  );
}

/**
 * A filter list in a query string, always optional: "?brandId=a,b" and "?brandId=a&brandId=b"
 * both give ["a", "b"]. Items are trimmed; empty ones and repeats are dropped.
 * - `ids`: UUIDs, lower-cased.
 * - `values`: one of these, in any case / spacing ("men" → "MEN").
 * - `maxLength`: free text such as sizes or colours.
 */
export function FilterListField(
  pluralLabel: string,
  max: number,
  check: { ids: true } | { values: readonly string[] } | { maxLength: number },
) {
  const each =
    'ids' in check
      ? (v: string) => v.toLowerCase()
      : 'values' in check
        ? (v: string) => toUpperEnumInput({ value: v }) as string
        : (v: string) => v;
  const itemRule =
    'ids' in check
      ? Matches(UUID_REGEX, {
          each: true,
          message: `Some of the selected ${lowerFirst(pluralLabel)} are not valid.`,
        })
      : 'values' in check
        ? IsIn([...check.values], {
            each: true,
            message: `Some of the selected ${lowerFirst(pluralLabel)} are not valid.`,
          })
        : MaxLength(check.maxLength, {
            each: true,
            message: `Each of the ${lowerFirst(pluralLabel)} can be at most ${check.maxLength} characters.`,
          });
  return applyDecorators(
    ApiProperty({
      type: String,
      isArray: true,
      required: false,
      maxItems: max,
      ...('ids' in check
        ? { format: 'uuid' }
        : 'values' in check
          ? { enum: [...check.values] }
          : {
              description:
                'Each value can contain up to ' +
                check.maxLength +
                ' characters.',
            }),
    }),
    Transform(({ value }) => {
      if (value === undefined || value === null || value === '')
        return undefined;
      const raw = (Array.isArray(value) ? value : [value])
        .flatMap((v) =>
          typeof v === 'string' || typeof v === 'number'
            ? String(v).split(',')
            : [v],
        )
        .map((v) => (typeof v === 'string' ? v.trim() : v))
        .filter((v) => v !== '');
      const list = raw.map((v) => (typeof v === 'string' ? each(v) : v));
      return list.length ? [...new Set(list)] : undefined;
    }),
    IsOptional(),
    IsArray({ message: `${pluralLabel} must be a list.` }),
    ArrayMaxSize(max, {
      message: `You can select up to ${max} ${lowerFirst(pluralLabel)}.`,
    }),
    IsString({
      each: true,
      message: `Some of the selected ${lowerFirst(pluralLabel)} are not valid.`,
    }),
    itemRule,
  );
}

/**
 * A list of short texts, e.g. sizes ["S", "M", "L"]. Each item is trimmed.
 * `optional`: the field may be left out; `allowEmpty`: [] is accepted (e.g. to clear a list).
 */
export function TextListField(
  pluralLabel: string,
  singularLabel: string,
  maxItems: number,
  maxLength: number,
  opts: { optional?: boolean; allowEmpty?: boolean } = {},
) {
  return applyDecorators(
    ApiProperty({
      type: 'array',
      required: !opts.optional,
      minItems: opts.allowEmpty ? 0 : 1,
      maxItems,
      items: { type: 'string', maxLength },
    }),
    Transform(({ value }) =>
      Array.isArray(value)
        ? value.map((v) =>
            typeof v === 'string' || typeof v === 'number'
              ? String(v).trim()
              : v,
          )
        : value,
    ),
    ...(opts.optional ? [IsOptional()] : []),
    IsArray({ message: `${pluralLabel} must be a list.` }),
    ...(opts.allowEmpty
      ? []
      : [
          ArrayNotEmpty({
            message: `Add at least one ${lowerFirst(singularLabel)}.`,
          }),
        ]),
    ArrayMaxSize(maxItems, {
      message: `You can add up to ${maxItems} ${lowerFirst(pluralLabel)} at a time.`,
    }),
    IsString({
      each: true,
      message: `Every ${lowerFirst(singularLabel)} must be text.`,
    }),
    IsNotEmpty({
      each: true,
      message: `${singularLabel} cannot be empty.`,
    }),
    MaxLength(maxLength, {
      each: true,
      message: `${singularLabel} can be at most ${maxLength} characters.`,
    }),
  );
}
