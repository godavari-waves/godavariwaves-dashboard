import { getTodayDateString } from '../utils/dateUtils.util';

export interface SubmitProfileUpdateRequestDto {
  field_name: string;
  requested_value: string;
  reason: string;
}

export function getDateOfBirthError(value: string, today = getTodayDateString()): string | null {
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000') ||
      Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return 'Enter a valid date of birth.';
  }
  if (value > today) return 'Date of birth cannot be in the future.';

  const cutoff = `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`;
  return value > cutoff ? 'You must be at least 18 years old.' : null;
}
