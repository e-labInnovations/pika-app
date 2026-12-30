import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../Icon";
import { rangeParams, type Range } from "../../lib/insights";
import { useColors } from "../../theme/colors";

export type YearMonth = { month: number; year: number };

/**
 * The calendar month a board section shows for a period: the period's last month, or the
 * current month while the period is still under way (so "Year" shows this month, not December).
 */
export function periodMonth(r: Range, now: Date = new Date()): YearMonth {
  const d = r.to < now ? r.to : r.from > now ? r.from : now;
  return { month: d.getMonth() + 1, year: d.getFullYear() };
}

/**
 * Month state for sections whose data is per calendar month (categories, tags): follows the
 * Insights period (snaps back whenever the period changes), and the arrows browse from there.
 */
export function usePeriodMonth(range: Range) {
  const key = `${range.from.getTime()}-${range.to.getTime()}`;
  const [ym, setYm] = useState<YearMonth>(() => periodMonth(range));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setYm(periodMonth(range)), [key]);
  const shift = (n: number) =>
    setYm(({ month, year }) => {
      const d = new Date(year, month - 1 + n, 1);
      return { month: d.getMonth() + 1, year: d.getFullYear() };
    });
  return { ...ym, prev: () => shift(-1), next: () => shift(1) };
}

export function monthLongName(ym: YearMonth): string {
  return new Date(ym.year, ym.month - 1).toLocaleString("en-US", { month: "long" });
}

/** History params for a whole local calendar month. */
export function yearMonthParams({ month, year }: YearMonth) {
  return rangeParams({ from: new Date(year, month - 1, 1), to: new Date(year, month, 0, 23, 59, 59, 999) });
}

/** ‹ Dec '26 › — the label opens that month in History. */
export function MonthStepper({
  month,
  year,
  onPrev,
  onNext,
}: YearMonth & { onPrev: () => void; onNext: () => void }) {
  const C = useColors();
  const label = `${monthLongName({ month, year }).slice(0, 3)} '${String(year).slice(2)}`;
  return (
    <View className="flex-row items-center gap-1">
      <TouchableOpacity onPress={onPrev} hitSlop={8} activeOpacity={0.7} accessibilityLabel="Previous month">
        <DynamicIcon name="chevron-left" size={15} color={C.onSurfaceVariant} />
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() =>
          router.push({
            pathname: "/transactions",
            params: { ...yearMonthParams({ month, year }), drill: String(Date.now()) },
          })
        }
        activeOpacity={0.8}
        className="px-2 py-0.5 rounded-full bg-surface-high"
      >
        <Text className="text-[11px] font-bold text-primary-bright">{label}</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={onNext} hitSlop={8} activeOpacity={0.7} accessibilityLabel="Next month">
        <DynamicIcon name="chevron-right" size={15} color={C.onSurfaceVariant} />
      </TouchableOpacity>
    </View>
  );
}
