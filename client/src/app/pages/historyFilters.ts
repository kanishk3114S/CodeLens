/**
 * The History date filter: two <input type="date"> values (YYYY-MM-DD, the user's local days, either
 * may be empty) as the exact instants the API filters by: from the start of the first day to the last
 * millisecond of the last, in the browser's time zone.
 */
export function dayRange(from: string, to: string): { from?: string; to?: string; error: string | null } {
  const start = parseDay(from, 0, 0, 0, 0);
  const end = parseDay(to, 23, 59, 59, 999);
  if ((from && !start) || (to && !end)) return { error: 'Enter a valid date.' };
  if (start && end && start > end) return { error: 'The start date is after the end date.' };
  return { from: start?.toISOString(), to: end?.toISOString(), error: null };
}

function parseDay(day: string, h: number, m: number, s: number, ms: number): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [y, mo, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(y, mo, d, h, m, s, ms);
  // reject days that roll over (2026-02-30)
  return date.getFullYear() === y && date.getMonth() === mo && date.getDate() === d ? date : null;
}
