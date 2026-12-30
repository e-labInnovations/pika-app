/**
 * Home screen helpers: month pace, "Needs you" list paging and short labels.
 * Pure (no React / RN imports), so it is unit-tested with node --test.
 */

export type CumPoint = { day: number; cum: number };

/** Cumulative value on `day`: the last point at or before it (0 before the first point). */
export function cumAt(points: CumPoint[], day: number): number {
  let v = 0;
  for (const p of points) {
    if (p.day > day) break;
    v = p.cum;
  }
  return v;
}

/**
 * This month's spend against the compare month by the same day of the month.
 * `diff` > 0 means more spent than last month by this day. Null without compare data.
 */
export function paceGap(
  pace: { days: CumPoint[]; compareDays: CumPoint[] } | null | undefined,
  day: number,
): { current: number; previous: number; diff: number } | null {
  if (!pace || !pace.compareDays.length) return null;
  const current = cumAt(pace.days, day);
  const previous = cumAt(pace.compareDays, day);
  return { current, previous, diff: current - previous };
}

/** Rows to show: the first `limit` unless expanded, plus how many are left out. */
export function pageRows<T>(rows: T[], expanded: boolean, limit = 4): { shown: T[]; more: number } {
  if (expanded || rows.length <= limit) return { shown: rows, more: 0 };
  return { shown: rows.slice(0, limit), more: rows.length - limit };
}

/** "Good morning" / "Good afternoon" / "Good evening" for the hour (0–23). */
export function greetingFor(hour: number): string {
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** First word of a display name; the e-mail's local part when there is no name. */
export function firstName(name?: string | null, email?: string | null): string {
  const n = (name ?? "").trim();
  if (n) return n.split(/\s+/)[0];
  const e = (email ?? "").trim();
  return e ? e.split("@")[0] : "";
}

/** Days in the month of `d`. */
export function daysInMonthOf(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}
