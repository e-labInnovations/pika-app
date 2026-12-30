/**
 * "This week": spend per day, Sunday to Saturday, always the current week whatever period the
 * board shows. Tap a day that has spend to open it in History.
 */
import { router } from "expo-router";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { InsightCard } from "./InsightCard";
import { Skeleton } from "../ui/Skeleton";
import { compactNumber, dayParams } from "../../lib/insights";
import { useGetWeeklyExpenses } from "../../services/gql/analytics/analytics.service";
import { useColors } from "../../theme/colors";

const DAYS = [
  { key: "sun", label: "Sun" },
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
] as const;

const BAR_H = 96;
const pad = (n: number) => String(n).padStart(2, "0");

export function ThisWeek({ fmt }: { fmt: (n: number | null | undefined) => string }) {
  const C = useColors();
  const { data, loading } = useGetWeeklyExpenses();

  const now = new Date();
  const todayIdx = now.getDay();
  const values = DAYS.map(({ key }) => Number(data?.days?.[key] ?? 0));
  const max = Math.max(...values, 1);
  const total = values.reduce((s, v) => s + v, 0);
  const showSkeleton = loading && !data;

  const dayKey = (i: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (todayIdx - i));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  return (
    <InsightCard title="This week" hint={showSkeleton ? undefined : `${fmt(total)} spent`}>
      <View className="flex-row items-end gap-1.5">
        {DAYS.map(({ label }, i) => {
          const v = values[i];
          const today = i === todayIdx;
          const color = today ? C.primaryBright : `${C.primaryBright}55`;
          return (
            <TouchableOpacity
              key={label}
              disabled={!(v > 0) || i > todayIdx}
              activeOpacity={0.7}
              onPress={() =>
                router.push({
                  pathname: "/transactions",
                  params: { ...dayParams(dayKey(i)), drill: String(Date.now()) },
                })
              }
              className="flex-1 items-center gap-1"
            >
              <Text
                className={`text-[9px] ${today ? "font-extrabold text-primary-bright" : "font-semibold text-on-surface-variant"}`}
                numberOfLines={1}
              >
                {!showSkeleton && v > 0 ? compactNumber(v) : " "}
              </Text>
              <View className="w-full justify-end" style={{ height: BAR_H }}>
                {showSkeleton ? (
                  <Skeleton height={Math.round(BAR_H * (0.3 + ((i * 37) % 60) / 100))} radius={6} style={{ width: "100%" }} />
                ) : (
                  <View
                    style={{
                      height: Math.max(3, Math.round((v / max) * BAR_H)),
                      borderTopLeftRadius: 6,
                      borderTopRightRadius: 6,
                      backgroundColor: v > 0 ? color : C.surfaceHighest,
                    }}
                  />
                )}
              </View>
              <Text
                className={`text-[10px] ${today ? "font-extrabold text-primary-bright" : "font-semibold text-on-surface-variant"}`}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {!showSkeleton && total === 0 ? (
        <Text className="text-[12px] text-on-surface-variant">No spending yet this week.</Text>
      ) : null}
    </InsightCard>
  );
}
