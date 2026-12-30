import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';

/**
 * Insights board: one server query (pika-v2 utilities/insightsBoard.ts) returning JSON.
 * Types are hand-written from that result shape; every key is always present, null where
 * it does not apply.
 */

export type BoardKpis = {
  spent: number;
  received: number;
  net: number;
  /** 0–1 share of income kept; null without income. */
  savingsRate: number | null;
  avgPerDay: number;
  count: number;
  moved: number;
};

export type CumPoint = { day: number; cum: number };

export type InsightsBoard = {
  period: { from: string; to: string; days: number; elapsedDays: number; isCurrent: boolean };
  compare: { from: string; to: string } | null;
  kpis: BoardKpis;
  compareKpis: BoardKpis | null;
  /** Last 7 calendar months ending with the period-end month, oldest first. */
  sparks: { spent: number[]; received: number[]; net: number[]; count: number[] };
  /** Only when the period is exactly one calendar month. */
  pace: null | {
    days: CumPoint[];
    compareDays: CumPoint[];
    usualDays: CumPoint[] | null;
    projected: number | null;
    usualTotal: number | null;
  };
  /** 12 calendar months ending with the period-end month, "YYYY-MM", oldest first. */
  months: { month: string; out: number; in: number; net: number; count: number }[];
  yoy: {
    year: number;
    months: { month: number; thisYear: number | null; lastYear: number | null }[];
    thisYearToDate: number;
    lastYearToDate: number;
  };
  /** Expense by top-level category, largest first. */
  categories: {
    /** null for transactions with no category. */
    id: string | null;
    name: string;
    icon: string | null;
    color: string | null;
    /** Tile colour; `color` is the icon drawn on it. Older servers omit it. */
    bgColor?: string | null;
    amount: number;
    count: number;
    compareAmount: number | null;
  }[];
  movers: { id: string; name: string; amount: number; compareAmount: number; diff: number }[];
  payees: { key: string; name: string; personId: string | null; amount: number; count: number }[];
  newPayees: { key: string; name: string; firstDate: string }[];
  heatmap: {
    slots: string[];
    /** [weekday Mon..Sun][3-hour slot] spend. */
    cells: number[][];
    busiest: { weekday: number; slot: number; share: number } | null;
    /** Rows left out because they have no time (00:00). */
    skipped?: number;
  };
  accounts: { id: string; name: string; amount: number; count: number }[];
  fixed: {
    total: number;
    count: number;
    share: number | null;
    items: { name: string; amount: number; nextDue: string | null }[];
  };
  people: { lent: number; gotBack: number; open: number; openPeople: number };
  calendar: { days: { day: string; out: number }[]; noSpendDays: number; longestNoSpendStreak: number };
};

// The result is JSON, so a plain document (no codegen) loses nothing.
const InsightsBoardDocument = gql`
  query InsightsBoard($from: String!, $to: String!, $compareFrom: String, $compareTo: String) {
    insightsBoard(from: $from, to: $to, compareFrom: $compareFrom, compareTo: $compareTo)
  }
`;

export type InsightsBoardVariables = {
  from: string;
  to: string;
  compareFrom: string | null;
  compareTo: string | null;
};

export const useInsightsBoard = (variables: InsightsBoardVariables) => {
  const { data, previousData, loading, error, refetch } = useQuery<
    { insightsBoard: InsightsBoard },
    InsightsBoardVariables
  >(InsightsBoardDocument, {
    variables,
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true,
  });
  // Keep the last board on screen (dimmed) while another period loads.
  const current = data?.insightsBoard ?? null;
  return {
    board: (current ?? previousData?.insightsBoard ?? null) as InsightsBoard | null,
    stale: !current && !!previousData?.insightsBoard,
    loading,
    error,
    refetch,
  };
};
