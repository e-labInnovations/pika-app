/**
 * "Tags": tag activity (out / in split, count) for one calendar month. Data is per month
 * (monthlyTags), so the month follows the board's period and the arrows browse from there.
 * Tap a tag for its transactions (same sheet as the old Home card); "All N tags" opens the
 * tags screen.
 */
import { router } from "expo-router";
import React, { useState } from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../Icon";
import { InsightCard } from "./InsightCard";
import { MonthStepper, usePeriodMonth } from "./MonthStepper";
import {
  TagDetailContent,
  TagRow,
  TagRowSkeleton,
  type TagActivity,
} from "../home/SpendingTagsCard";
import type { Range } from "../../lib/insights";
import { useGetMonthlyTags } from "../../services/gql/analytics/analytics.service";
import { useColors } from "../../theme/colors";

const SHOWN = 5;

export function MonthTags({ range, fmt }: { range: Range; fmt: (n: number) => string }) {
  const C = useColors();
  const { month, year, prev, next } = usePeriodMonth(range);
  const [selected, setSelected] = useState<TagActivity | null>(null);

  const { data, loading } = useGetMonthlyTags({ month, year });
  const tags = (data?.data ?? [])
    .filter((t): t is TagActivity => t != null && t.totalTransactionCount > 0)
    .sort((a, b) => b.totalAmount - a.totalAmount);
  const showSkeleton = loading && !data;

  return (
    <InsightCard title="Tags" right={<MonthStepper month={month} year={year} onPrev={prev} onNext={next} />}>
      <View className="gap-3.5">
        {showSkeleton ? (
          [1, 2, 3].map((i) => <TagRowSkeleton key={i} />)
        ) : tags.length > 0 ? (
          tags
            .slice(0, SHOWN)
            .map((tag) => <TagRow key={tag.id} tag={tag} fmt={fmt} onPress={() => setSelected(tag)} />)
        ) : (
          <View className="py-5 items-center gap-1.5">
            <DynamicIcon name="tag" size={26} color={C.outlineVariant} />
            <Text className="text-[13px] text-on-surface-variant">No tag activity this month</Text>
          </View>
        )}
      </View>
      {!showSkeleton && tags.length > SHOWN ? (
        <TouchableOpacity
          onPress={() => router.push({ pathname: "/analytics/tags", params: { month, year } })}
          activeOpacity={0.75}
          className="py-3 rounded-[14px] items-center bg-surface-high"
        >
          <Text className="text-[13px] font-bold text-primary-bright">All {tags.length} tags</Text>
        </TouchableOpacity>
      ) : null}

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <TouchableOpacity
          className="flex-1"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
          activeOpacity={1}
          onPress={() => setSelected(null)}
        />
        <View className="absolute bottom-0 left-0 right-0 rounded-t-3xl bg-surface-low">
          {selected ? (
            <TagDetailContent tag={selected} month={month} year={year} onClose={() => setSelected(null)} />
          ) : null}
        </View>
      </Modal>
    </InsightCard>
  );
}
