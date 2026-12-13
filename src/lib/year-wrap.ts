/**
 * Year in review ("Pika Wrapped"): turns the backend `yearWrap` JSON into story cards.
 * Pure, so it is unit-tested with node --test.
 */

export type YearWrap = {
  year: number;
  totals: {
    spent: number;
    earned: number;
    saved: number;
    savingsRate: number | null;
    transactions: number;
    fromSms: number;
  };
  months: { month: number; spent: number; earned: number }[];
  topCategories: { id: string; name: string; icon: string | null; color: string | null; amount: number; share: number }[];
  biggestMonth: { month: number; name: string; spent: number } | null;
  topPayee: { title: string; count: number; amount: number } | null;
  biggestExpense: { title: string; amount: number; date: string } | null;
  topFriend: { id: string; name: string; count: number; amount: number } | null;
  noSpendStreak: { days: number; from: string; to: string } | null;
  currency?: string | null;
  timezone?: string;
};

export type WrapCardKey =
  | "empty"
  | "intro"
  | "totals"
  | "categories"
  | "month"
  | "payee"
  | "biggest"
  | "friend"
  | "streak"
  | "count"
  | "outro";

export type WrapCard = {
  key: WrapCardKey;
  kicker: string;
  headline: string;
  lines: string[];
  /** Ranked rows (top categories). */
  items?: { label: string; value: string; color?: string | null; icon?: string | null }[];
  /** Bars for the month card: 12 values, 0..1. */
  bars?: number[];
  /** Two background colours for the card gradient. */
  colors: [string, string];
};

/** December shows this year's wrap, January still shows last year's. Other months: none. */
export function wrapYearFor(now: Date): number | null {
  const m = now.getMonth();
  if (m === 11) return now.getFullYear();
  if (m === 0) return now.getFullYear() - 1;
  return null;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]}` : iso;
};
const times = (n: number) => (n === 1 ? "once" : `${n} times`);

export function buildWrapCards(w: YearWrap, fmt: (n: number) => string): WrapCard[] {
  const t = w.totals;
  if (!t.transactions) {
    return [
      {
        key: "empty",
        kicker: `${w.year} wrapped`,
        headline: "A quiet year",
        lines: ["No transactions recorded this year.", "Add a few and come back for your wrap."],
        colors: ["#4a90e2", "#1e3a8a"],
      },
    ];
  }

  const cards: WrapCard[] = [
    {
      key: "intro",
      kicker: "Pika wrapped",
      headline: `Your ${w.year}`,
      lines: ["A look back at your money this year.", "Tap to continue."],
      colors: ["#4a90e2", "#1e3a8a"],
    },
  ];

  const totalsLines = [`Earned ${fmt(t.earned)}`];
  if (t.saved >= 0) {
    totalsLines.push(`Saved ${fmt(t.saved)}${t.savingsRate != null ? ` · ${pct(t.savingsRate)} of income` : ""}`);
  } else {
    totalsLines.push(`Spent ${fmt(-t.saved)} more than you earned`);
  }
  cards.push({ key: "totals", kicker: "You spent", headline: fmt(t.spent), lines: totalsLines, colors: ["#059669", "#064e3b"] });

  if (w.topCategories.length) {
    cards.push({
      key: "categories",
      kicker: "Where it went",
      headline: w.topCategories[0].name,
      lines: [`Your top category, ${pct(w.topCategories[0].share)} of spending`],
      items: w.topCategories.map((c) => ({ label: c.name, value: `${fmt(c.amount)} · ${pct(c.share)}`, color: c.color, icon: c.icon })),
      colors: ["#f97316", "#9a3412"],
    });
  }

  if (w.biggestMonth) {
    const max = Math.max(...w.months.map((m) => m.spent), 1);
    cards.push({
      key: "month",
      kicker: "Your biggest month",
      headline: w.biggestMonth.name,
      lines: [`${fmt(w.biggestMonth.spent)} spent`],
      bars: w.months.map((m) => m.spent / max),
      colors: ["#8b5cf6", "#4c1d95"],
    });
  }

  if (w.topPayee) {
    cards.push({
      key: "payee",
      kicker: "Your regular",
      headline: w.topPayee.title,
      lines: [`${times(w.topPayee.count)} · ${fmt(w.topPayee.amount)}`],
      colors: ["#ec4899", "#831843"],
    });
  }

  if (w.biggestExpense) {
    cards.push({
      key: "biggest",
      kicker: "Biggest single spend",
      headline: fmt(w.biggestExpense.amount),
      lines: [`${w.biggestExpense.title} · ${shortDate(w.biggestExpense.date)}`],
      colors: ["#ef4444", "#7f1d1d"],
    });
  }

  if (w.topFriend) {
    cards.push({
      key: "friend",
      kicker: "Your money buddy",
      headline: w.topFriend.name,
      lines: [`${times(w.topFriend.count)} together · ${fmt(w.topFriend.amount)}`],
      colors: ["#14b8a6", "#134e4a"],
    });
  }

  if (w.noSpendStreak && w.noSpendStreak.days > 0) {
    const s = w.noSpendStreak;
    cards.push({
      key: "streak",
      kicker: "Longest no-spend streak",
      headline: `${s.days} ${s.days === 1 ? "day" : "days"}`,
      lines: [s.from === s.to ? shortDate(s.from) : `${shortDate(s.from)} – ${shortDate(s.to)}`],
      colors: ["#0ea5e9", "#0c4a6e"],
    });
  }

  const countLines = [`That's about ${Math.max(1, Math.round(t.transactions / 52))} a week.`];
  if (t.fromSms > 0) countLines.push(`${t.fromSms} captured from bank SMS for you.`);
  cards.push({ key: "count", kicker: "You logged", headline: `${t.transactions} transactions`, lines: countLines, colors: ["#6366f1", "#312e81"] });

  cards.push({
    key: "outro",
    kicker: `That was ${w.year}`,
    headline: t.saved >= 0 ? `${fmt(t.saved)} saved` : "Onwards",
    lines: [`See you in ${w.year + 1}.`],
    colors: ["#4a90e2", "#1e3a8a"],
  });

  return cards;
}
