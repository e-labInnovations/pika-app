/**
 * Home: total balance (eye toggle) and this month so far — spent / received / net, the spending
 * pace against last month by the same day, budgets, and the way into Insights. With balances
 * hidden every amount shows dots and the "% from last month" change is left out.
 */
import { router } from "expo-router";
import React, { useMemo } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { DynamicIcon } from "../Icon";
import { STATUS_COLOR, rupees } from "../budgets/BudgetBar";
import { useMeasuredWidth } from "../insights/InsightCard";
import { Skeleton } from "../ui/Skeleton";
import { useFormatMoney, useFormatMoneyWhole } from "../../lib/format-currency";
import { daysInMonthOf, paceGap } from "../../lib/home";
import { boardVariables, compareRange, cumPath, niceMax, periodRange } from "../../lib/insights";
import { useInsightsBoard } from "../../services/gql/analytics/insightsBoard.service";
import { useBudgets } from "../../services/gql/budgets/budgets.service";
import { useColors } from "../../theme/colors";

const DOTS = "••••";
const CHART_H = 56;

type Props = {
  showBalance: boolean;
  onToggle: () => void;
  totalBalance?: number | null;
  balanceChangePercent?: number | null;
  income?: number | null;
  expenses?: number | null;
  surplus?: number | null;
  monthName?: string | null;
  loading?: boolean;
};

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View className="flex-1 min-w-0" style={{ gap: 2 }}>
      <Text className="text-[12px] text-on-surface-variant">{label}</Text>
      <Text className="text-[16px] font-bold" style={{ color }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
    </View>
  );
}

/** This month's cumulative spend (solid) against last month's (dashed), no axes. */
function PaceLine({ days, compareDays, monthDays }: { days: { day: number; cum: number }[]; compareDays: { day: number; cum: number }[]; monthDays: number }) {
  const C = useColors();
  const [width, onLayout] = useMeasuredWidth();
  const xMax = Math.max(monthDays, ...days.map((d) => d.day), ...compareDays.map((d) => d.day), 1);
  const yMax = niceMax(Math.max(...days.map((d) => d.cum), ...compareDays.map((d) => d.cum), 1));
  const h = CHART_H - 4;
  return (
    <View onLayout={onLayout} style={{ height: CHART_H }} accessible={false} importantForAccessibility="no-hide-descendants">
      {width > 0 && (
        <Svg width={width} height={CHART_H}>
          <Path
            d={cumPath(compareDays, xMax, yMax, width, h)}
            transform="translate(0 2)"
            stroke={C.outline}
            strokeWidth={1.5}
            strokeDasharray="5 4"
            fill="none"
          />
          <Path
            d={cumPath(days, xMax, yMax, width, h)}
            transform="translate(0 2)"
            stroke={C.primaryBright}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      )}
    </View>
  );
}

export function BalanceMonthCard({
  showBalance,
  onToggle,
  totalBalance,
  balanceChangePercent,
  income,
  expenses,
  surplus,
  monthName,
  loading,
}: Props) {
  const C = useColors();
  const fmt = useFormatMoney();
  const whole = useFormatMoneyWhole();
  const m = (s: string) => (showBalance ? s : DOTS);

  const now = new Date();
  const today = now.toDateString();
  const day = now.getDate();
  const monthDays = daysInMonthOf(now);
  // Same variables as the Insights board's default (this month vs last month to date), so they share the cache.
  const variables = useMemo(() => {
    const range = periodRange("month", new Date());
    return boardVariables(range, compareRange(range, "previous", new Date()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today]);
  const { board } = useInsightsBoard(variables);
  const pace = board?.period.isCurrent ? board.pace : null;
  const gap = paceGap(pace, day);

  const { budgets: allBudgets } = useBudgets();
  const budgets = allBudgets.filter((b) => !b.archived).slice(0, 4);

  const month = monthName ?? now.toLocaleString("en-US", { month: "long" });
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleString("en-US", { month: "short" });
  const changeUp = (balanceChangePercent ?? 0) >= 0;
  const net = surplus ?? 0;

  let paceLead = "";
  let paceColor: string = C.onSurfaceVariant;
  if (gap) {
    const slower = gap.diff <= 0;
    paceColor = slower ? C.secondary : C.tertiary;
    if (Math.abs(gap.diff) < 1) paceLead = "About the same";
    else if (showBalance) paceLead = `${whole(Math.abs(gap.diff))} ${slower ? "less" : "more"}`;
    else paceLead = slower ? "Spending slower" : "Spending faster";
  }

  return (
    <View className="rounded-[20px] bg-surface-mid p-4" style={{ gap: 12 }}>
      {/* Balance */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 min-w-0" style={{ gap: 2 }}>
          <Text className="text-[12px] text-on-surface-variant">Total balance</Text>
          {loading && totalBalance == null ? (
            <Skeleton width={160} height={28} radius={8} />
          ) : (
            <Text
              className="text-[24px] font-extrabold text-on-surface"
              style={{ letterSpacing: showBalance ? -0.5 : 3 }}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {showBalance ? (totalBalance != null ? fmt(totalBalance) : "—") : "••••••"}
            </Text>
          )}
          {showBalance && balanceChangePercent != null && (
            <View className="flex-row items-center gap-1">
              <DynamicIcon name={changeUp ? "trending-up" : "trending-down"} size={13} color={changeUp ? C.secondary : C.tertiary} />
              <Text className="text-[12px] font-semibold" style={{ color: changeUp ? C.secondary : C.tertiary }}>
                {`${changeUp ? "+" : ""}${balanceChangePercent.toFixed(1)}% from last month`}
              </Text>
            </View>
          )}
        </View>
        <TouchableOpacity
          onPress={onToggle}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={showBalance ? "Hide balances" : "Show balances"}
          className="w-11 h-11 rounded-full items-center justify-center bg-surface-high"
        >
          <DynamicIcon name={showBalance ? "eye" : "eye-off"} size={19} color={C.onSurfaceVariant} strokeWidth={2} />
        </TouchableOpacity>
      </View>

      <View className="h-px" style={{ backgroundColor: `${C.outlineVariant}66` }} />

      {/* This month */}
      <View className="flex-row items-baseline justify-between">
        <Text className="text-[15px] font-bold text-on-surface" accessibilityRole="header">
          {month} so far
        </Text>
        <Text className="text-[12px] text-on-surface-variant">
          Day {day} of {monthDays}
        </Text>
      </View>
      {loading && income == null ? (
        <Skeleton width="100%" height={36} radius={8} />
      ) : (
        <View className="flex-row gap-2">
          <Stat label="Spent" value={m(whole(Math.abs(expenses ?? 0)))} color={C.tertiary} />
          <Stat label="Received" value={m(whole(Math.abs(income ?? 0)))} color={C.secondary} />
          <Stat label="Net" value={m(`${net < 0 ? "−" : ""}${whole(Math.abs(net))}`)} color={C.onSurface} />
        </View>
      )}

      {pace && gap && (
        <View style={{ gap: 6 }}>
          <PaceLine days={pace.days} compareDays={pace.compareDays} monthDays={monthDays} />
          <Text className="text-[13px] text-on-surface-variant">
            <Text className="font-bold" style={{ color: paceColor }}>
              {paceLead}
            </Text>
            {paceLead === "About the same" ? " as " : " than "}
            {prevMonth} by this day
          </Text>
        </View>
      )}

      {/* Budgets */}
      {budgets.length > 0 && (
        <View style={{ gap: 8 }}>
          <View className="flex-row items-center justify-between">
            <Text className="text-[12px] font-semibold text-on-surface-variant">Budgets</Text>
            <TouchableOpacity
              onPress={() => router.push("/settings/budgets")}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Manage budgets"
            >
              <Text className="text-[12px] font-semibold" style={{ color: C.primary }}>
                Manage
              </Text>
            </TouchableOpacity>
          </View>
          {budgets.map((b) => {
            const color = STATUS_COLOR[b.status];
            return (
              <TouchableOpacity
                key={b.id}
                activeOpacity={0.8}
                onPress={() => router.push({ pathname: "/transactions", params: { categoryId: b.categories.join(",") } })}
                accessibilityLabel={`${b.category.name} budget`}
                style={{ gap: 4, minHeight: 32, justifyContent: "center" }}
              >
                <View className="flex-row justify-between gap-2">
                  <Text className="flex-1 text-[12px] font-semibold text-on-surface" numberOfLines={1}>
                    {b.category.name}
                  </Text>
                  <Text className="text-[12px] font-bold" style={{ color }}>
                    {showBalance ? `${rupees(b.spent)} of ${rupees(b.amount)}` : `${DOTS} of ${DOTS}`}
                  </Text>
                </View>
                <View className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: `${C.outlineVariant}44` }}>
                  <View style={{ width: `${Math.min(b.percent, 100)}%`, height: "100%", backgroundColor: color, borderRadius: 999 }} />
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <TouchableOpacity
        onPress={() => router.push("/analytics/insights")}
        activeOpacity={0.8}
        accessibilityRole="button"
        className="flex-row items-center justify-center gap-2 rounded-[14px] bg-surface-high"
        style={{ minHeight: 44 }}
      >
        <DynamicIcon name="chart-line" size={16} color={C.primary} strokeWidth={2} />
        <Text className="text-[14px] font-bold" style={{ color: C.primary }}>
          Open Insights
        </Text>
      </TouchableOpacity>
    </View>
  );
}
