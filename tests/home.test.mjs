import { test } from "node:test";
import assert from "node:assert/strict";
import { cumAt, paceGap, pageRows, greetingFor, firstName, daysInMonthOf } from "../src/lib/home.ts";

test("cumAt takes the last point at or before the day", () => {
  const pts = [
    { day: 1, cum: 100 },
    { day: 3, cum: 250 },
    { day: 7, cum: 400 },
  ];
  assert.equal(cumAt(pts, 0), 0);
  assert.equal(cumAt(pts, 1), 100);
  assert.equal(cumAt(pts, 5), 250);
  assert.equal(cumAt(pts, 31), 400);
  assert.equal(cumAt([], 10), 0);
});

test("paceGap compares by the same day of the month", () => {
  const pace = {
    days: [
      { day: 1, cum: 500 },
      { day: 10, cum: 2000 },
    ],
    compareDays: [
      { day: 2, cum: 1000 },
      { day: 10, cum: 3500 },
      { day: 30, cum: 9000 },
    ],
  };
  assert.deepEqual(paceGap(pace, 10), { current: 2000, previous: 3500, diff: -1500 });
  assert.equal(paceGap({ days: pace.days, compareDays: [] }, 10), null);
  assert.equal(paceGap(null, 10), null);
});

test("pageRows shows four and counts the rest until expanded", () => {
  const rows = [1, 2, 3, 4, 5, 6, 7];
  assert.deepEqual(pageRows(rows, false), { shown: [1, 2, 3, 4], more: 3 });
  assert.deepEqual(pageRows(rows, true), { shown: rows, more: 0 });
  assert.deepEqual(pageRows([1, 2], false), { shown: [1, 2], more: 0 });
});

test("greetingFor and firstName", () => {
  assert.equal(greetingFor(8), "Good morning");
  assert.equal(greetingFor(13), "Good afternoon");
  assert.equal(greetingFor(20), "Good evening");
  assert.equal(firstName("Mohammed Ashad"), "Mohammed");
  assert.equal(firstName("", "ash@example.com"), "ash");
  assert.equal(firstName(null, null), "");
});

test("daysInMonthOf handles February and December", () => {
  assert.equal(daysInMonthOf(new Date(2026, 1, 10)), 28);
  assert.equal(daysInMonthOf(new Date(2028, 1, 10)), 29);
  assert.equal(daysInMonthOf(new Date(2026, 11, 30)), 31);
});
