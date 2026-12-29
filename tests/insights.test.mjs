import { test } from "node:test";
import assert from "node:assert/strict";
import {
  periodRange,
  compareRange,
  rangeDays,
  wholeMonths,
  rangeLabel,
  boardVariables,
  monthParams,
  dayParams,
  monthShort,
  pctChange,
  kpiDelta,
  compactNumber,
  percent,
  niceMax,
  sparkPath,
  cumPath,
  donutAngles,
  arcPath,
  heatLevel,
  topWithOther,
  calendarWeeks,
} from "../src/lib/insights.ts";

// 2026-12-13 15:30 local time
const now = new Date(2026, 11, 13, 15, 30);
const iso = (d) => d.toISOString();
const endOf = (y, m) => new Date(y, m + 1, 1, 0, 0, 0, -1);

test("periodRange: calendar presets in local time", () => {
  const m = periodRange("month", now);
  assert.equal(iso(m.from), iso(new Date(2026, 11, 1)));
  assert.equal(iso(m.to), iso(endOf(2026, 11)));
  const lm = periodRange("last_month", now);
  assert.equal(iso(lm.from), iso(new Date(2026, 10, 1)));
  assert.equal(iso(lm.to), iso(endOf(2026, 10)));
  const q = periodRange("quarter", now);
  assert.equal(iso(q.from), iso(new Date(2026, 9, 1)));
  assert.equal(iso(q.to), iso(endOf(2026, 11)));
  const y = periodRange("year", now);
  assert.equal(iso(y.from), iso(new Date(2026, 0, 1)));
  assert.equal(iso(y.to), iso(endOf(2026, 11)));
  // January: last month and quarter cross the year
  const jan = new Date(2027, 0, 5);
  assert.equal(iso(periodRange("last_month", jan).from), iso(new Date(2026, 11, 1)));
  assert.equal(iso(periodRange("quarter", jan).from), iso(new Date(2026, 10, 1)));
});

test("periodRange: custom covers whole days, swapped ends are fixed", () => {
  const r = periodRange("custom", now, { from: new Date(2026, 11, 20, 9), to: new Date(2026, 11, 3, 18) });
  assert.equal(iso(r.from), iso(new Date(2026, 11, 3)));
  assert.equal(iso(r.to), iso(new Date(2026, 11, 20, 23, 59, 59, 999)));
  assert.equal(rangeDays(r), 18);
  // no custom range yet → this month
  assert.equal(iso(periodRange("custom", now, null).from), iso(new Date(2026, 11, 1)));
});

test("wholeMonths / rangeDays", () => {
  assert.equal(wholeMonths(periodRange("month", now)), 1);
  assert.equal(wholeMonths(periodRange("quarter", now)), 3);
  assert.equal(wholeMonths(periodRange("year", now)), 12);
  assert.equal(wholeMonths({ from: new Date(2026, 11, 3), to: endOf(2026, 11) }), 0);
  assert.equal(rangeDays(periodRange("month", now)), 31);
  assert.equal(rangeDays(periodRange("year", now)), 365);
});

test("compareRange: previous keeps whole months, else same number of days right before", () => {
  assert.equal(compareRange(periodRange("month", now), "none"), null);
  const pm = compareRange(periodRange("month", new Date(2026, 2, 10)), "previous");
  assert.equal(iso(pm.from), iso(new Date(2026, 1, 1)));
  assert.equal(iso(pm.to), iso(endOf(2026, 1)));
  const pq = compareRange(periodRange("quarter", now), "previous");
  assert.equal(iso(pq.from), iso(new Date(2026, 6, 1)));
  assert.equal(iso(pq.to), iso(endOf(2026, 8)));
  const custom = periodRange("custom", now, { from: new Date(2026, 11, 3), to: new Date(2026, 11, 20) });
  const pc = compareRange(custom, "previous");
  assert.equal(iso(pc.from), iso(new Date(2026, 10, 15)));
  assert.equal(iso(pc.to), iso(new Date(2026, 11, 2, 23, 59, 59, 999)));
  assert.equal(rangeDays(pc), rangeDays(custom));
});

test("compareRange: a period under way compares to date", () => {
  const d5 = new Date(2026, 11, 5, 10);
  // This month on 5 Dec → 1–5 Nov
  const pm = compareRange(periodRange("month", d5), "previous", d5);
  assert.equal(iso(pm.from), iso(new Date(2026, 10, 1)));
  assert.equal(iso(pm.to), iso(new Date(2026, 10, 5, 23, 59, 59, 999)));
  // On 31 Dec → all of November (no 31 Nov)
  const d31 = new Date(2026, 11, 31, 10);
  assert.equal(iso(compareRange(periodRange("month", d31), "previous", d31).to), iso(endOf(2026, 10)));
  // 31 Mar → Feb 28
  const m31 = new Date(2026, 2, 31, 10);
  assert.equal(iso(compareRange(periodRange("month", m31), "previous", m31).to), iso(endOf(2026, 1)));
  // Quarter Oct–Dec on 5 Dec → 1 Jul – 5 Sep
  const pq = compareRange(periodRange("quarter", d5), "previous", d5);
  assert.equal(iso(pq.from), iso(new Date(2026, 6, 1)));
  assert.equal(iso(pq.to), iso(new Date(2026, 8, 5, 23, 59, 59, 999)));
  // Year on 5 Dec, last year → 1 Jan – 5 Dec 2025
  const ly = compareRange(periodRange("year", d5), "last_year", d5);
  assert.equal(iso(ly.from), iso(new Date(2025, 0, 1)));
  assert.equal(iso(ly.to), iso(new Date(2025, 11, 5, 23, 59, 59, 999)));
  // Custom 3–20 Dec on 5 Dec → the first 3 days of the 18 before
  const custom = periodRange("custom", d5, { from: new Date(2026, 11, 3), to: new Date(2026, 11, 20) });
  const pc = compareRange(custom, "previous", d5);
  assert.equal(iso(pc.from), iso(new Date(2026, 10, 15)));
  assert.equal(iso(pc.to), iso(new Date(2026, 10, 17, 23, 59, 59, 999)));
  // A finished period keeps the whole compare range
  const last = compareRange(periodRange("last_month", d5), "previous", d5);
  assert.equal(iso(last.to), iso(endOf(2026, 9)));
});

test("compareRange: last year shifts dates by a year, clamping 29 Feb", () => {
  const ly = compareRange(periodRange("month", now), "last_year");
  assert.equal(iso(ly.from), iso(new Date(2025, 11, 1)));
  assert.equal(iso(ly.to), iso(endOf(2025, 11)));
  const feb = compareRange(periodRange("month", new Date(2028, 1, 10)), "last_year");
  assert.equal(iso(feb.to), iso(endOf(2027, 1)));
  const leap = compareRange({ from: new Date(2028, 1, 29), to: new Date(2028, 1, 29, 23, 59, 59, 999) }, "last_year");
  assert.equal(iso(leap.from), iso(new Date(2027, 1, 28)));
  assert.equal(iso(leap.to), iso(new Date(2027, 1, 28, 23, 59, 59, 999)));
});

test("rangeLabel", () => {
  assert.equal(rangeLabel(periodRange("month", now)), "Dec 2026");
  assert.equal(rangeLabel(periodRange("quarter", now)), "Oct – Dec 2026");
  assert.equal(rangeLabel(periodRange("year", now)), "2026");
  assert.equal(rangeLabel(periodRange("quarter", new Date(2027, 0, 5))), "Nov 2026 – Jan 2027");
  assert.equal(
    rangeLabel(periodRange("custom", now, { from: new Date(2026, 11, 3), to: new Date(2026, 11, 20) })),
    "3 Dec – 20 Dec 2026",
  );
  assert.equal(rangeLabel(periodRange("custom", now, { from: now, to: now })), "13 Dec 2026");
});

test("boardVariables: ISO instants, compare null when off", () => {
  const r = periodRange("month", now);
  assert.deepEqual(boardVariables(r, null), {
    from: iso(r.from),
    to: iso(r.to),
    compareFrom: null,
    compareTo: null,
  });
  const c = compareRange(r, "previous");
  assert.equal(boardVariables(r, c).compareFrom, iso(new Date(2026, 10, 1)));
});

test("drill params and month names", () => {
  assert.deepEqual(monthParams("2026-02"), { dateFrom: iso(new Date(2026, 1, 1)), dateTo: iso(endOf(2026, 1)) });
  assert.deepEqual(dayParams("2026-03-05"), {
    dateFrom: iso(new Date(2026, 2, 5)),
    dateTo: iso(new Date(2026, 2, 5, 23, 59, 59, 999)),
  });
  assert.equal(monthShort("2026-03"), "Mar");
  assert.equal(monthShort("2026-12", true), "Dec '26");
});

test("pctChange / kpiDelta: spending up is bad, income up is good, savings in points", () => {
  assert.equal(pctChange(120, 100), 0.2);
  assert.equal(pctChange(5, 0), null);
  assert.equal(pctChange(0, 0), 0);
  assert.equal(pctChange(5, null), null);

  assert.deepEqual(kpiDelta("spent", 120, 100), { dir: "up", text: "▲ 20%", tone: "bad" });
  assert.deepEqual(kpiDelta("spent", 80, 100), { dir: "down", text: "▼ 20%", tone: "good" });
  assert.deepEqual(kpiDelta("received", 120, 100), { dir: "up", text: "▲ 20%", tone: "good" });
  assert.deepEqual(kpiDelta("avgPerDay", 103, 100), { dir: "up", text: "▲ 3%", tone: "bad" });
  assert.equal(kpiDelta("count", 12, 10).tone, "neutral");
  assert.deepEqual(kpiDelta("savingsRate", 0.31, 0.25), { dir: "up", text: "▲ 6 pts", tone: "good" });
  assert.deepEqual(kpiDelta("net", -50, 100), { dir: "down", text: "▼ 150%", tone: "bad" });
  assert.deepEqual(kpiDelta("spent", 100, 100), { dir: "flat", text: "no change", tone: "neutral" });
  assert.deepEqual(kpiDelta("spent", 500, 0), { dir: "up", text: "▲ new", tone: "bad" });
  assert.equal(kpiDelta("spent", 100, null), null);
  assert.equal(kpiDelta("savingsRate", null, 0.2), null);
  assert.equal(kpiDelta("spent", 104.5, 100).text, "▲ 4.5%");
});

test("compactNumber / percent", () => {
  assert.equal(compactNumber(950), "950");
  assert.equal(compactNumber(12500), "12.5k");
  assert.equal(compactNumber(1200000), "1.2M");
  assert.equal(compactNumber(-2000), "-2k");
  assert.equal(percent(0.234), "23%");
  assert.equal(percent(null), "—");
});

test("niceMax rounds up to a readable axis top", () => {
  assert.equal(niceMax(0), 1);
  assert.equal(niceMax(7), 10);
  assert.equal(niceMax(18000), 20000);
  assert.equal(niceMax(23000), 25000);
  assert.equal(niceMax(41000), 50000);
  assert.equal(niceMax(100), 100);
});

test("sparkPath / cumPath", () => {
  assert.equal(sparkPath([], 60, 20), "");
  assert.equal(sparkPath([0, 10], 60, 20, 0), "M0 20 L60 0");
  assert.equal(sparkPath([5, 5, 5], 60, 20), "M0 10 L30 10 L60 10");
  assert.equal(sparkPath([3], 60, 20), "M30 10");
  assert.equal(
    cumPath([{ day: 1, cum: 0 }, { day: 31, cum: 100 }], 31, 100, 300, 100),
    "M0 100 L300 0",
  );
  assert.equal(cumPath([], 31, 100, 300, 100), "");
});

test("donutAngles / arcPath", () => {
  const a = donutAngles([30, 0, 10]);
  assert.equal(a.length, 2);
  assert.equal(a[0].index, 0);
  assert.equal(a[1].index, 2);
  assert.ok(Math.abs(a[0].end - Math.PI * 1.5) < 1e-9);
  assert.ok(Math.abs(a[1].end - Math.PI * 2) < 1e-9);
  assert.deepEqual(donutAngles([0, 0]), []);
  const p = arcPath(50, 50, 40, 25, 0, Math.PI);
  assert.ok(p.startsWith("M50 10 A40 40 0 0 1 50 90"));
  // a full ring (one segment) still draws: two half arcs per circle, ends that differ
  const ring = arcPath(66, 66, 66, 48, 0, Math.PI * 2);
  const arcs = [...ring.matchAll(/M([\d.]+) ([\d.]+) A[\d.]+ [\d.]+ 0 1 (\d) ([\d.]+) ([\d.]+) A[\d.]+ [\d.]+ 0 1 \d ([\d.]+) ([\d.]+) Z/g)];
  assert.equal(arcs.length, 2, ring);
  for (const [, x1, y1, , x2, y2, x3, y3] of arcs) {
    assert.notDeepEqual([x1, y1], [x2, y2]);
    assert.deepEqual([x3, y3], [x1, y1]);
  }
  assert.deepEqual(arcs.map((a) => a[3]), ["1", "0"]); // inner runs the other way → a hole
  assert.ok(ring.startsWith("M66 0 A66 66 0 1 1 66 132"));
});

test("heatLevel / topWithOther", () => {
  assert.equal(heatLevel(0, 100), 0);
  assert.equal(heatLevel(5, 0), 0);
  assert.equal(heatLevel(1, 100), 1);
  assert.equal(heatLevel(51, 100), 3);
  assert.equal(heatLevel(100, 100), 4);
  const t = topWithOther([{ amount: 5 }, { amount: 50 }, { amount: 20 }, { amount: 1 }], 2);
  assert.deepEqual(t.items.map((i) => i.amount), [50, 20]);
  assert.equal(t.other, 6);
});

test("calendarWeeks: Monday-first columns, padding nulls, missing days are 0", () => {
  // 2026-12-02 is a Wednesday; 2026-12-08 a Tuesday
  const weeks = calendarWeeks([
    { day: "2026-12-02", out: 10 },
    { day: "2026-12-08", out: 30 },
  ]);
  assert.equal(weeks.length, 2);
  assert.deepEqual(weeks[0].slice(0, 3), [null, null, { day: "2026-12-02", out: 10 }]);
  assert.deepEqual(weeks[0][3], { day: "2026-12-03", out: 0 });
  assert.deepEqual(weeks[1][1], { day: "2026-12-08", out: 30 });
  assert.equal(weeks[1][2], null);
  assert.deepEqual(calendarWeeks([]), []);
});
