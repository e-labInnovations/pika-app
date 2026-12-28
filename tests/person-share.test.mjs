import { test } from "node:test";
import assert from "node:assert/strict";
import { statementRange, balanceLine, statementHtml, STATEMENT_PRESETS } from "../src/lib/person-share.ts";

const fmt = (n) => `₹${n.toFixed(2)}`;
// 2026-12-13 15:30 local time
const now = new Date(2026, 11, 13, 15, 30);

test("statementRange: calendar months in local time, ending now", () => {
  const r = (p) => statementRange(p, now);
  assert.deepEqual([r("this_month").from, r("this_month").to], [new Date(2026, 11, 1).toISOString(), now.toISOString()]);
  assert.deepEqual([r("last_month").from, r("last_month").to], [new Date(2026, 10, 1).toISOString(), new Date(2026, 11, 1, 0, 0, 0, -1).toISOString()]);
  assert.equal(r("last_3_months").from, new Date(2026, 9, 1).toISOString());
  assert.equal(r("last_6_months").from, new Date(2026, 6, 1).toISOString());
  assert.equal(r("this_year").from, new Date(2026, 0, 1).toISOString());
  assert.deepEqual([r("all").from, r("all").to], [null, null]);
  assert.equal(r("last_month").label, "Nov 2026");
  assert.equal(r("last_3_months").label, "Oct – Dec 2026");
  assert.equal(r("all").label, "All time");
  assert.ok(STATEMENT_PRESETS.length >= 6);
});

test("balanceLine reads from the user's side", () => {
  assert.equal(balanceLine(-450, "Rony", fmt), "Rony owes you ₹450.00");
  assert.equal(balanceLine(120, "Rony", fmt), "You owe Rony ₹120.00");
  assert.equal(balanceLine(0, "Rony", fmt), "All settled with Rony");
});

test("statementHtml: rows, balances, escaped titles, nothing private", () => {
  const html = statementHtml(
    {
      person: { id: "p", name: "Rony", avatar: null },
      opening: -1000,
      closing: -450,
      balance: -450,
      rows: [
        { transaction: "a", title: "Paid back <cash>", date: "2026-10-10T06:00:00.000Z", effect: 400, kind: "received", balance: -600 },
        { transaction: "b", title: "Lunch he paid", date: "2026-10-20T06:00:00.000Z", effect: 150, kind: "paid_for_you", balance: -450 },
      ],
      totals: { owed_more: 0, paid_back: 550 },
      openShares: [],
    },
    { fmt, periodLabel: "Oct 2026", ownerName: "Ashad", generatedAt: new Date(2026, 11, 13) },
  );
  assert.match(html, /<html/);
  assert.match(html, /Rony owes you ₹1000\.00/); // opening
  assert.match(html, /Rony owes you ₹450\.00/); // closing
  assert.match(html, /Paid back &lt;cash&gt;/);
  assert.match(html, /Paid you back/);
  assert.match(html, /Paid for you/);
  assert.match(html, /Oct 2026/);
  assert.doesNotMatch(html, /<cash>/);
});

test("openFor: how long a balance has been open, in local calendar days", async () => {
  const { openFor } = await import("../src/lib/person-share.ts");
  assert.equal(openFor(null, now), null);
  assert.equal(openFor("not a date", now), null);
  assert.equal(openFor(new Date(2026, 11, 13, 1).toISOString(), now), "today");
  assert.equal(openFor(new Date(2026, 11, 12, 23).toISOString(), now), "1 day");
  assert.equal(openFor(new Date(2026, 10, 20).toISOString(), now), "23 days");
  assert.equal(openFor(new Date(2026, 8, 1).toISOString(), now), "3 months");
});
