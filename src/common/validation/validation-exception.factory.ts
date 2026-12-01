import { ValidationError } from 'class-validator';
import { AppError, FieldError } from '@/common/messages/app-error';

/** When a field breaks several rules, show the most useful one (required → type → format → length). */
const PRIORITY = [
  'isNotEmpty',
  'isDefined',
  'arrayNotEmpty',
  'isString',
  'isInt',
  'isNumber',
  'isBoolean',
  'isArray',
  'isEnum',
  'isIn',
  'isEmail',
  'matches',
  'isDateString',
  'isGstStateCode',
  'minLength',
  'maxLength',
  'min',
  'max',
  'arrayMaxSize',
  'nestedValidation',
];

function humanize(property: string): string {
  const words = property
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.]/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function flatten(errors: ValidationError[], parent = ''): FieldError[] {
  const out: FieldError[] = [];
  for (const error of errors) {
    const field = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) {
      const keys = Object.keys(error.constraints);
      const key = PRIORITY.find((k) => keys.includes(k)) ?? keys[0];
      let message = error.constraints[key];
      if (key === 'unknownValue' || key === 'whitelistValidation') {
        message = 'The request contains details we could not read.';
      } else if (message.startsWith(`${error.property} `)) {
        // Safety net: a raw class-validator default ("legalName must be …") never reaches users.
        message = `${humanize(error.property)} is not valid.`;
      }
      out.push({ field, message });
    }
    if (error.children?.length) out.push(...flatten(error.children, field));
  }
  return out;
}

/**
 * ValidationPipe → one AppError: `message` lists every problem in plain sentences,
 * `errors` gives { field, message } pairs so forms can highlight each field.
 */
export function validationExceptionFactory(
  errors: ValidationError[],
): AppError {
  const fieldErrors = flatten(errors);
  return new AppError('VALIDATION_FAILED', {
    params: { summary: fieldErrors.map((e) => e.message).join(' ') },
    errors: fieldErrors,
  });
}
