/**
 * The days around which many restaurants keep other hours than the ones Nosh has.
 * A fixed list, worked out for any year; days moved to a Monday because the holiday
 * falls on a weekend are not in it.  Pure.
 */

const FIXED: Readonly<Record<string, string>> = {
  '01-01': 'New Year’s Day',
  '07-04': 'Independence Day',
  '12-24': 'Christmas Eve',
  '12-25': 'Christmas Day',
  '12-31': 'New Year’s Eve',
};

export const HOLIDAY_NOTE = 'Holiday hours may differ. Call first.';

/** The holiday on a local date, "YYYY-MM-DD", or null. */
export function holidayOn(date: string): string | null {
  const fixed = FIXED[date.slice(5)];
  if (fixed) return fixed;
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (weekday === 1 && m === 5 && d > 24) return 'Memorial Day'; // the last Monday
  if (weekday === 1 && m === 9 && d <= 7) return 'Labor Day'; // the first Monday
  if (weekday === 4 && m === 11 && d >= 22 && d <= 28) return 'Thanksgiving'; // the fourth Thursday
  return null;
}
