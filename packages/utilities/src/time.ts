/** Default display timezone for India (MS §29: store UTC, display Asia/Kolkata). */
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

export function formatIst(date: Date, locale = 'en-IN'): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: DEFAULT_TIMEZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
