import { test } from "node:test";
import assert from "node:assert/strict";
import { wrapYearFor, buildWrapCards } from "../src/lib/year-wrap.ts";

const fmt = (n) => `₹${Math.round(n)}`;

const wrap = {
  year: 2026,
  totals: { spent: 120000, earned: 200000, saved: 80000, savingsRate: 0.4, transactions: 640, fromSms: 410 },
  months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, spent: 10000, earned: 0 })),
  topCategories: [
    { id: "c1", name: "Food", icon: "utensils", color: "#f97316", amount: 40000, share: 0.333 },
    { id: "c2", name: "Travel", icon: "plane", color: "#3b82f6", amount: 20000, share: 0.167 },
  ],
  biggestMonth: { month: 10, name: "October", spent: 18000 },
  topPayee: { title: "Swiggy", count: 84, amount: 21000 },
  biggestExpense: { title: "Laptop", amount: 65000, date: "2026-03-02T10:00:00.000Z" },
  topFriend: { id: "p1", name: "Rony", count: 23, amount: 9400 },
  noSpendStreak: { days: 6, from: "2026-08-10", to: "2026-08-15" },
  currency: "INR",
  timezone: "Asia/Kolkata",
};

test("wrapYearFor: December shows this year, January last year, else none", () => {
  assert.equal(wrapYearFor(new Date(2026, 11, 1)), 2026);
  assert.equal(wrapYearFor(new Date(2027, 0, 31)), 2026);
  assert.equal(wrapYearFor(new Date(2027, 1, 1)), null);
  assert.equal(wrapYearFor(new Date(2026, 5, 15)), null);
});

test("buildWrapCards: full year gives intro, stats and a closing card in order", () => {
  const cards = buildWrapCards(wrap, fmt);
  assert.deepEqual(
    cards.map((c) => c.key),
    ["intro", "totals", "categories", "month", "payee", "biggest", "friend", "streak", "count", "outro"],
  );
  const totals = cards.find((c) => c.key === "totals");
  assert.equal(totals.headline, "₹120000");
  assert.ok(totals.lines.some((l) => l.includes("40%")));
  const cats = cards.find((c) => c.key === "categories");
  assert.deepEqual(cats.items.map((i) => i.label), ["Food", "Travel"]);
  assert.equal(cats.items[0].value, "₹40000 · 33%");
  assert.equal(cards.find((c) => c.key === "friend").headline, "Rony");
  assert.equal(cards.find((c) => c.key === "streak").headline, "6 days");
  assert.ok(cards.find((c) => c.key === "count").lines.some((l) => l.includes("410")));
  assert.ok(cards.every((c) => c.headline && c.kicker));
});

test("buildWrapCards: missing pieces drop their cards; negative savings reads as overspent", () => {
  const thin = {
    ...wrap,
    totals: { ...wrap.totals, earned: 100000, saved: -20000, savingsRate: -0.2, fromSms: 0 },
    topCategories: [],
    biggestMonth: null,
    topPayee: null,
    biggestExpense: null,
    topFriend: null,
    noSpendStreak: null,
  };
  const cards = buildWrapCards(thin, fmt);
  assert.deepEqual(cards.map((c) => c.key), ["intro", "totals", "count", "outro"]);
  assert.ok(cards[1].lines.some((l) => /more than you earned/.test(l)));
  assert.ok(!cards[2].lines.some((l) => /SMS/.test(l)));
});

test("buildWrapCards: empty year is one card", () => {
  const empty = { ...wrap, totals: { spent: 0, earned: 0, saved: 0, savingsRate: null, transactions: 0, fromSms: 0 } };
  const cards = buildWrapCards(empty, fmt);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].key, "empty");
});
