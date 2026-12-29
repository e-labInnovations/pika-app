/**
 * Insights board helpers: period ranges, compare ranges, KPI deltas and chart geometry.
 * Pure (no React / RN imports), so it is unit-tested with node --test.
 */

// ── Periods ─────────────────────────────────────────────────────────────────────

export type PeriodPreset = "month" | "last_month" | "quarter" | "year" | "custom";
export type CompareMode = "none" | "previous" | "last_year";

export type Range = { from: Date; to: Date };

export const PERIOD_PRESETS: { key: PeriodPreset; label: string }[] = [
  { key: "month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "quarter", label: "Quarter" },
  { key: "year", label: "Year" },
  { key: "custom", label: "Custom" },
];

export const COMPARE_MODES: { key: CompareMode; label: string }[] = [
  { key: "none", label: "No compare" },
  { key: "previous", label: "Previous period" },
  { key: "last_year", label: "Same period last year" },
];

/** The server caps one range at 400 days. */
export const MAX_RANGE_DAYS = 400;

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WEEKDAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
/** Last millisecond of month `m` (0-based, may overflow) of year `y`, local time. */
const endOfMonth = (y: number, m: number) => new Date(y, m + 1, 1, 0, 0, 0, -1);
const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

/**
 * Local-time range for a preset. Month/quarter/year end at the end of the calendar period
 * (the server caps at today for elapsed days). Custom uses the given days, start-to-end of day.
 */
export function periodRange(preset: PeriodPreset, now: Date, custom?: Range | null): Range {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case "last_month":
      return { from: new Date(y, m - 1, 1), to: endOfMonth(y, m - 1) };
    case "quarter":
      // last 3 calendar months including the current one
      return { from: new Date(y, m - 2, 1), to: endOfMonth(y, m) };
    case "year":
      return { from: new Date(y, 0, 1), to: endOfMonth(y, 11) };
    case "custom":
      if (custom) {
        const a = startOfDay(custom.from);
        const b = endOfDay(custom.to);
        return a <= b ? { from: a, to: b } : { from: startOfDay(custom.to), to: endOfDay(custom.from) };
      }
      return { from: new Date(y, m, 1), to: endOfMonth(y, m) };
    case "month":
    default:
      return { from: new Date(y, m, 1), to: endOfMonth(y, m) };
  }
}

/** Number of local calendar days the range touches (inclusive). */
export function rangeDays(r: Range): number {
  const a = Date.UTC(r.from.getFullYear(), r.from.getMonth(), r.from.getDate());
  const b = Date.UTC(r.to.getFullYear(), r.to.getMonth(), r.to.getDate());
  return Math.round((b - a) / 86400000) + 1;
}

/** Whole calendar months (1st 00:00 → last day 23:59:59.999)? Returns how many, else 0. */
export function wholeMonths(r: Range): number {
  const f = r.from;
  const t = r.to;
  if (f.getDate() !== 1 || f.getHours() || f.getMinutes() || f.getSeconds() || f.getMilliseconds()) return 0;
  const next = new Date(t.getTime() + 1);
  if (next.getDate() !== 1 || next.getHours() || next.getMinutes() || next.getSeconds()) return 0;
  const n = (next.getFullYear() - f.getFullYear()) * 12 + (next.getMonth() - f.getMonth());
  return n > 0 ? n : 0;
}

/** Shift a date by whole years, clamping the day (29 Feb → 28 Feb). */
function shiftYears(d: Date, years: number, end: boolean): Date {
  const y = d.getFullYear() + years;
  const day = Math.min(d.getDate(), daysInMonth(y, d.getMonth()));
  const shifted = new Date(y, d.getMonth(), day);
  return end ? endOfDay(shifted) : shifted;
}

/**
 * The range to compare against. "previous" = same length right before (whole months stay whole
 * months, so March compares with February); "last_year" = the same dates one year earlier.
 *
 * With `now` inside the period, the period is only partly over, so the compare range is cut to
 * the same point (to date): on 5 Dec, Dec compares with 1–5 Nov, not all of November.
 */
export function compareRange(r: Range, mode: CompareMode, now?: Date): Range | null {
  const full = fullCompareRange(r, mode);
  if (!full || !now || now < r.from || now > r.to) return full;
  let cap: Date;
  if (mode === "last_year") {
    cap = shiftYears(now, -1, true);
  } else {
    const months = wholeMonths(r);
    if (months) {
      const y = now.getFullYear();
      const m = now.getMonth() - months;
      cap = endOfDay(new Date(y, m, Math.min(now.getDate(), daysInMonth(y, m))));
    } else {
      const elapsed = rangeDays({ from: r.from, to: now });
      cap = endOfDay(new Date(full.from.getFullYear(), full.from.getMonth(), full.from.getDate() + elapsed - 1));
    }
  }
  return cap < full.to ? { from: full.from, to: cap } : full;
}

function fullCompareRange(r: Range, mode: CompareMode): Range | null {
  if (mode === "none") return null;
  const months = wholeMonths(r);
  if (mode === "last_year") {
    if (months) {
      const f = new Date(r.from.getFullYear() - 1, r.from.getMonth(), 1);
      return { from: f, to: endOfMonth(f.getFullYear(), f.getMonth() + months - 1) };
    }
    return { from: shiftYears(r.from, -1, false), to: shiftYears(r.to, -1, true) };
  }
  if (months) {
    const f = new Date(r.from.getFullYear(), r.from.getMonth() - months, 1);
    return { from: f, to: new Date(r.from.getTime() - 1) };
  }
  const days = rangeDays(r);
  const from = new Date(r.from.getFullYear(), r.from.getMonth(), r.from.getDate() - days);
  return { from, to: new Date(r.from.getTime() - 1) };
}

/** "Dec 2026", "Oct – Dec 2026", "2026", "3 Dec – 20 Dec 2026", "Nov 2025 – Jan 2026". */
export function rangeLabel(r: Range): string {
  const f = r.from;
  const t = r.to;
  const months = wholeMonths(r);
  if (months === 12 && f.getMonth() === 0) return String(f.getFullYear());
  if (months === 1) return `${SHORT_MONTHS[f.getMonth()]} ${f.getFullYear()}`;
  if (months > 1) {
    return f.getFullYear() === t.getFullYear()
      ? `${SHORT_MONTHS[f.getMonth()]} – ${SHORT_MONTHS[t.getMonth()]} ${t.getFullYear()}`
      : `${SHORT_MONTHS[f.getMonth()]} ${f.getFullYear()} – ${SHORT_MONTHS[t.getMonth()]} ${t.getFullYear()}`;
  }
  const d = (x: Date) => `${x.getDate()} ${SHORT_MONTHS[x.getMonth()]}`;
  if (rangeDays(r) === 1) return `${d(f)} ${f.getFullYear()}`;
  return f.getFullYear() === t.getFullYear()
    ? `${d(f)} – ${d(t)} ${t.getFullYear()}`
    : `${d(f)} ${f.getFullYear()} – ${d(t)} ${t.getFullYear()}`;
}

/**
 * Variables for the insightsBoard query (ISO instants of the local boundaries).
 *
 * Assumption: the device time zone is the profile time zone. Ranges are built on the device
 * clock, while the server buckets days and months in the profile zone (Settings → Timezone).
 * If the two differ (a traveller, a device left on UTC), a month's edges land in the
 * neighbouring day of the server's month, so pace can drop out and drill-downs cover slightly
 * different days. The History screen's date filters make the same assumption.
 */
export function boardVariables(r: Range, cmp: Range | null) {
  return {
    from: r.from.toISOString(),
    to: r.to.toISOString(),
    compareFrom: cmp ? cmp.from.toISOString() : null,
    compareTo: cmp ? cmp.to.toISOString() : null,
  };
}

// ── History drill-down params ─────────────────────────────────────────────────

export type DrillParams = { dateFrom: string; dateTo: string };

export function rangeParams(r: Range): DrillParams {
  return { dateFrom: r.from.toISOString(), dateTo: r.to.toISOString() };
}

/** "2026-03" → whole local month. */
export function monthParams(month: string): DrillParams {
  const [y, m] = month.split("-").map(Number);
  return rangeParams({ from: new Date(y, m - 1, 1), to: endOfMonth(y, m - 1) });
}

/** "2026-03-05" → that local day. */
export function dayParams(day: string): DrillParams {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return rangeParams({ from: startOfDay(date), to: endOfDay(date) });
}

/** "2026-03" → "Mar"; with year → "Mar '26". */
export function monthShort(month: string, withYear = false): string {
  const [y, m] = month.split("-").map(Number);
  const name = SHORT_MONTHS[(m - 1 + 12) % 12] ?? month;
  return withYear ? `${name} '${String(y).slice(2)}` : name;
}

export function monthName(m: number): string {
  return SHORT_MONTHS[(m - 1 + 12) % 12] ?? "";
}

// ── Deltas ──────────────────────────────────────────────────────────────────────

export type KpiKey = "spent" | "received" | "net" | "savingsRate" | "avgPerDay" | "count" | "moved";
export type Tone = "good" | "bad" | "neutral";
export type Delta = { dir: "up" | "down" | "flat"; text: string; tone: Tone };

/** Which way is good for each KPI: 1 = up is good, -1 = up is bad, 0 = neither. */
const GOOD_DIR: Record<KpiKey, 1 | -1 | 0> = {
  spent: -1,
  avgPerDay: -1,
  received: 1,
  net: 1,
  savingsRate: 1,
  count: 0,
  moved: 0,
};

/** Relative change (0.12 = +12%); null when there is nothing to compare with. */
export function pctChange(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return (cur - prev) / Math.abs(prev);
}

/**
 * ▲▼ label and tone for a KPI against the compare period. Savings rate (a 0–1 ratio) moves
 * in percentage points; others in percent. A new value from nothing reads "new".
 */
export function kpiDelta(key: KpiKey, cur: number | null | undefined, prev: number | null | undefined): Delta | null {
  if (cur == null || prev == null) return null;
  const diff = cur - prev;
  const dir: Delta["dir"] = Math.abs(diff) < 1e-9 ? "flat" : diff > 0 ? "up" : "down";
  const good = GOOD_DIR[key];
  const tone: Tone = dir === "flat" || good === 0 ? "neutral" : (dir === "up") === (good === 1) ? "good" : "bad";
  const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "";
  let text: string;
  if (key === "savingsRate") {
    const pts = Math.round(Math.abs(diff) * 100);
    text = dir === "flat" ? "no change" : `${arrow} ${pts} pts`;
  } else {
    const pct = pctChange(cur, prev);
    if (dir === "flat") text = "no change";
    else if (pct == null) text = `${arrow} new`;
    else {
      const p = Math.abs(pct) * 100;
      text = `${arrow} ${p >= 10 ? Math.round(p) : Math.round(p * 10) / 10}%`;
    }
  }
  return { dir, text, tone };
}

// ── Number formatting ─────────────────────────────────────────────────────────

/** Short axis labels: 950 → "950", 12_500 → "12.5k", 1_200_000 → "1.2M". */
export function compactNumber(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const trim = (x: number) => String(Math.round(x * 10) / 10);
  if (a >= 1e6) return `${sign}${trim(a / 1e6)}M`;
  if (a >= 1e3) return `${sign}${trim(a / 1e3)}k`;
  return `${sign}${Math.round(a)}`;
}

/** 0.234 → "23%". */
export function percent(r: number | null | undefined): string {
  if (r == null || !Number.isFinite(r)) return "—";
  return `${Math.round(r * 100)}%`;
}

// ── Chart geometry ────────────────────────────────────────────────────────────

/** A round axis maximum ≥ v (1, 2, 2.5, 5 × 10^k). */
export function niceMax(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * exp >= v) return step * exp;
  }
  return 10 * exp;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Polyline path through values spread across w, scaled into h (flat series → middle). */
export function sparkPath(values: number[], w: number, h: number, pad = 2): string {
  const vals = values.filter((v) => Number.isFinite(v));
  if (vals.length === 0) return "";
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min;
  const innerH = h - pad * 2;
  const step = vals.length > 1 ? w / (vals.length - 1) : 0;
  return vals
    .map((v, i) => {
      const x = vals.length > 1 ? i * step : w / 2;
      const y = span === 0 ? h / 2 : pad + innerH - ((v - min) / span) * innerH;
      return `${i === 0 ? "M" : "L"}${r1(x)} ${r1(y)}`;
    })
    .join(" ");
}

/** Path for cumulative {day, cum} points on a 1..xMax by 0..yMax grid. */
export function cumPath(points: { day: number; cum: number }[], xMax: number, yMax: number, w: number, h: number): string {
  if (!points.length || xMax <= 0) return "";
  const sx = (d: number) => (xMax <= 1 ? 0 : ((d - 1) / (xMax - 1)) * w);
  const sy = (v: number) => h - (Math.max(0, v) / (yMax || 1)) * h;
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${r1(sx(p.day))} ${r1(sy(p.cum))}`).join(" ");
}

/** Start/end angles (radians, clockwise from 12 o'clock) for donut segments; zeros dropped. */
export function donutAngles(values: number[]): { index: number; start: number; end: number }[] {
  const total = values.reduce((s, v) => s + (v > 0 ? v : 0), 0);
  if (total <= 0) return [];
  let a = 0;
  const out: { index: number; start: number; end: number }[] = [];
  values.forEach((v, index) => {
    if (v <= 0) return;
    const sweep = (v / total) * Math.PI * 2;
    out.push({ index, start: a, end: a + sweep });
    a += sweep;
  });
  return out;
}

/** SVG path for a ring segment between radii inner..outer, start..end radians. */
export function arcPath(cx: number, cy: number, outer: number, inner: number, start: number, end: number): string {
  const pt = (r: number, a: number) => [r1(cx + r * Math.sin(a)), r1(cy - r * Math.cos(a))];
  if (end - start >= Math.PI * 2 - 1e-6) {
    // A full ring: an arc whose ends meet draws nothing, so each circle is two half arcs.
    // The inner circle runs the other way so it cuts a hole under the nonzero fill rule.
    const half = (r: number, sweep: 0 | 1) => {
      const [ax, ay] = pt(r, start);
      const [bx, by] = pt(r, start + Math.PI);
      return `M${ax} ${ay} A${r} ${r} 0 1 ${sweep} ${bx} ${by} A${r} ${r} 0 1 ${sweep} ${ax} ${ay} Z`;
    };
    return `${half(outer, 1)} ${half(inner, 0)}`;
  }
  const e = end;
  const large = e - start > Math.PI ? 1 : 0;
  const [x1, y1] = pt(outer, start);
  const [x2, y2] = pt(outer, e);
  const [x3, y3] = pt(inner, e);
  const [x4, y4] = pt(inner, start);
  return `M${x1} ${y1} A${outer} ${outer} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${inner} ${inner} 0 ${large} 0 ${x4} ${y4} Z`;
}

/** 0 for nothing, else 1..4 by share of the max. */
export function heatLevel(v: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (!(v > 0) || !(max > 0)) return 0;
  const l = Math.ceil((v / max) * 4);
  return Math.min(4, Math.max(1, l)) as 1 | 2 | 3 | 4;
}

/** Top n items plus one "Other" holding the rest (for the stacked account bar). */
export function topWithOther<T extends { amount: number }>(
  items: T[],
  n: number,
): { items: T[]; other: number } {
  const sorted = [...items].sort((a, b) => b.amount - a.amount);
  const head = sorted.slice(0, n);
  const other = sorted.slice(n).reduce((s, i) => s + i.amount, 0);
  return { items: head, other };
}

export type CalendarCell = { day: string; out: number } | null;

const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * Columns of 7 (Mon..Sun) for the calendar heatmap, oldest week first. Cells before the first
 * day or after the last are null; days missing from the list count as 0.
 */
export function calendarWeeks(days: { day: string; out: number }[]): CalendarCell[][] {
  if (!days.length) return [];
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const map = new Map(sorted.map((d) => [d.day, d.out]));
  const toUtc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const first = toUtc(sorted[0].day);
  const last = toUtc(sorted[sorted.length - 1].day);
  const mondayIdx = (t: number) => (new Date(t).getUTCDay() + 6) % 7;
  const start = first - mondayIdx(first) * 86400000;
  const weeks: CalendarCell[][] = [];
  for (let t = start; t <= last; t += 7 * 86400000) {
    const col: CalendarCell[] = [];
    for (let i = 0; i < 7; i++) {
      const d = t + i * 86400000;
      if (d < first || d > last) col.push(null);
      else {
        const k = dayKey(d);
        col.push({ day: k, out: map.get(k) ?? 0 });
      }
    }
    weeks.push(col);
  }
  return weeks;
}
