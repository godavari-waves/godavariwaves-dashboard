const dateOnlyPattern = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatProfileValue(field: string, value?: string | null, empty = 'Not Set'): string {
  if (!value) return empty;
  if (field !== 'date_of_birth') return value;
  // Format the stored calendar date without converting through a browser timezone.
  return value.replace(dateOnlyPattern, '$3/$2/$1');
}

export function getDateOfBirthError(value: string, currentValue?: string | null, timeZone = 'Asia/Kolkata'): string | null {
  if (!value) return 'Choose a date of birth.';
  const date = new Date(`${value}T00:00:00Z`);
  if (!dateOnlyPattern.test(value) || value.startsWith('0000') ||
      Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return 'Enter a valid date of birth.';
  }

  const parts = new Intl.DateTimeFormat('en-GB', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone,
  }).formatToParts();
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (value > `${year}-${month}-${day}`) return 'Date of birth cannot be in the future.';
  if (value > `${year - 18}-${month}-${day}`) return 'You must be at least 18 years old.';
  if (value === currentValue) return 'Choose a date of birth different from your current one.';
  return null;
}

export function formatRequestDate(value: string, timeZone = 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone }).format(new Date(value));
}
