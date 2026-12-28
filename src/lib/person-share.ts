/**
 * Pure helpers for sharing a person's balance: the statement period, the balance sentence
 * and the PDF statement HTML. The statement is for the friend, so it shows only dates,
 * titles and amounts (the backend sends nothing else).
 *
 * Balance sign as on the backend: negative = they owe the user, positive = the user owes them.
 */

export type StatementPreset =
  | "this_month"
  | "last_month"
  | "last_3_months"
  | "last_6_months"
  | "this_year"
  | "all";

export const STATEMENT_PRESETS: { key: StatementPreset; label: string }[] = [
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "last_3_months", label: "3 months" },
  { key: "last_6_months", label: "6 months" },
  { key: "this_year", label: "This year" },
  { key: "all", label: "All time" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

function spanLabel(from: Date, to: Date): string {
  if (from.getFullYear() === to.getFullYear()) {
    if (from.getMonth() === to.getMonth()) return monthYear(from);
    return `${MONTHS[from.getMonth()]} – ${monthYear(to)}`;
  }
  return `${monthYear(from)} – ${monthYear(to)}`;
}

/** Local calendar range for a preset, as ISO strings (null = unbounded). "N months" counts this month. */
export function statementRange(
  preset: StatementPreset,
  now: Date = new Date(),
): { from: string | null; to: string | null; label: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const startOf = (months: number) => new Date(y, m - months, 1);
  switch (preset) {
    case "this_month":
      return { from: startOf(0).toISOString(), to: now.toISOString(), label: monthYear(now) };
    case "last_month": {
      const from = startOf(1);
      return { from: from.toISOString(), to: new Date(y, m, 1, 0, 0, 0, -1).toISOString(), label: monthYear(from) };
    }
    case "last_3_months":
    case "last_6_months": {
      const from = startOf(preset === "last_3_months" ? 2 : 5);
      return { from: from.toISOString(), to: now.toISOString(), label: spanLabel(from, now) };
    }
    case "this_year":
      return { from: new Date(y, 0, 1).toISOString(), to: now.toISOString(), label: String(y) };
    default:
      return { from: null, to: null, label: "All time" };
  }
}

type Fmt = (n: number) => string;

/** "Rony owes you ₹450.00" / "You owe Rony ₹120.00" / "All settled with Rony". */
export function balanceLine(balance: number, name: string, fmt: Fmt): string {
  if (Math.abs(balance) < 0.005) return `All settled with ${name}`;
  return balance < 0 ? `${name} owes you ${fmt(-balance)}` : `You owe ${name} ${fmt(balance)}`;
}

export type StatementKind = "lent" | "received" | "settled_share" | "share" | "paid_for_you";

export type PersonStatement = {
  person: { id: string; name: string; avatar: string | null };
  from?: string | null;
  to?: string | null;
  opening: number;
  closing: number;
  balance: number;
  rows: { transaction: string; title: string; date: string; effect: number; kind: StatementKind; balance: number }[];
  totals: { owed_more: number; paid_back: number };
  openShares: { transaction: string; title: string; date: string | null; share: number; paid: number; remaining: number }[];
};

const KIND_LABEL: Record<StatementKind, string> = {
  lent: "You paid / lent",
  share: "Their share",
  received: "Paid you back",
  paid_for_you: "Paid for you",
  settled_share: "Settled a share",
};

const esc = (s: string) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const day = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/** The statement as a printable HTML page (for expo-print). */
export function statementHtml(
  s: PersonStatement,
  opts: { fmt: Fmt; periodLabel: string; ownerName?: string | null; generatedAt?: Date },
): string {
  const name = s.person.name;
  const { fmt } = opts;
  const line = (b: number) => esc(balanceLine(b, name, fmt));
  const rows = s.rows
    .map(
      (r) => `<tr>
        <td class="d">${day(r.date)}</td>
        <td><div class="t">${esc(r.title)}</div><div class="k">${KIND_LABEL[r.kind] ?? ""}</div></td>
        <td class="n owe">${r.effect < 0 ? fmt(-r.effect) : ""}</td>
        <td class="n paid">${r.effect > 0 ? fmt(r.effect) : ""}</td>
        <td class="n b">${line(r.balance)}</td>
      </tr>`,
    )
    .join("");
  const shares = s.openShares.length
    ? `<h2>Still open</h2><table><thead><tr><th>Date</th><th>For</th><th class="n">Share</th><th class="n">Paid</th><th class="n">Left</th></tr></thead><tbody>${s.openShares
        .map(
          (o) =>
            `<tr><td class="d">${o.date ? day(o.date) : ""}</td><td>${esc(o.title)}</td><td class="n">${fmt(o.share)}</td><td class="n">${fmt(o.paid)}</td><td class="n owe">${fmt(o.remaining)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : "";
  const generated = opts.generatedAt ?? new Date();
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box}body{font-family:-apple-system,Roboto,Helvetica,Arial,sans-serif;color:#111827;margin:28px;font-size:12px}
    header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #4a90e2;padding-bottom:10px;margin-bottom:14px}
    h1{font-size:20px;margin:0}h2{font-size:14px;margin:22px 0 6px}.sub{color:#6b7280;margin-top:2px}.brand{color:#4a90e2;font-weight:800;font-size:16px}
    .cards{display:flex;gap:10px;margin:12px 0 16px}.card{flex:1;background:#f3f4f6;border-radius:10px;padding:10px 12px}.card .l{color:#6b7280;font-size:10px;text-transform:uppercase;letter-spacing:.6px}.card .v{font-weight:700;font-size:13px;margin-top:3px}
    table{width:100%;border-collapse:collapse}th{text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#6b7280;border-bottom:1px solid #e5e7eb;padding:6px 4px}
    td{border-bottom:1px solid #f1f5f9;padding:7px 4px;vertical-align:top}.n{text-align:right;white-space:nowrap}.d{white-space:nowrap;color:#374151}.t{font-weight:600}.k{color:#6b7280;font-size:10px}
    .owe{color:#dc2626}.paid{color:#059669}.b{color:#374151;font-size:11px}.empty{color:#6b7280;padding:18px 0;text-align:center}
    footer{margin-top:22px;color:#9ca3af;font-size:10px;text-align:center}
  </style></head><body>
    <header><div><h1>Statement with ${esc(name)}</h1><div class="sub">${esc(opts.periodLabel)}${opts.ownerName ? ` · from ${esc(opts.ownerName)}` : ""}</div></div><div class="brand">Pika</div></header>
    <div class="cards">
      <div class="card"><div class="l">Start of period</div><div class="v">${line(s.opening)}</div></div>
      <div class="card"><div class="l">End of period</div><div class="v">${line(s.closing)}</div></div>
      <div class="card"><div class="l">Today</div><div class="v">${line(s.balance)}</div></div>
    </div>
    <table><thead><tr><th>Date</th><th>Description</th><th class="n">Owed more</th><th class="n">Paid / covered</th><th class="n">Balance</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="empty">Nothing in this period.</td></tr>`}</tbody></table>
    ${shares}
    <footer>Generated ${day(generated.toISOString())} with Pika</footer>
  </body></html>`;
}

/**
 * How long a balance has been open, from the backend's `openSince` (the oldest item still
 * making it up): "today", "1 day", "23 days", then "3 months". Null when settled.
 */
export function openFor(openSince: string | null | undefined, now: Date = new Date()): string | null {
  if (!openSince) return null;
  const since = new Date(openSince);
  if (isNaN(since.getTime())) return null;
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.max(0, Math.round((day(now) - day(since)) / 86_400_000));
  if (days === 0) return "today";
  if (days < 60) return `${days} day${days === 1 ? "" : "s"}`;
  return `${Math.floor(days / 30)} months`;
}
