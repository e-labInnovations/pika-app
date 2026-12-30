/**
 * "All categories": every top-level category's spend for one calendar month, with its share
 * bar and (on demand) its sub-categories. Data is per month (monthlyCategories), so the month
 * follows the board's period and the arrows browse from there. Tap a row for its transactions
 * (same sheet as the old Home card); "All N categories" opens the categories screen.
 */
import { router } from "expo-router";
import React, { useState } from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../Icon";
import { InsightCard } from "./InsightCard";
import { categoryAccent, categoryTile, isNearWhite } from "@/lib/categoryColor";
import { MonthStepper, usePeriodMonth } from "./MonthStepper";
import { Skeleton } from "../ui/Skeleton";
import { CategoryDetailContent, type CategoryItem } from "../home/TopCategoriesCard";
import { percent, type Range } from "../../lib/insights";
import { useGetMonthlyCategories } from "../../services/gql/analytics/analytics.service";
import { useColors } from "../../theme/colors";

const SHOWN = 5;

export function MonthCategories({
  range,
  fmt,
}: {
  range: Range;
  fmt: (n: number | null | undefined) => string;
}) {
  const C = useColors();
  const { month, year, prev, next } = usePeriodMonth(range);
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<{ category: CategoryItem; categoryIds: string[] } | null>(null);

  const { data, loading } = useGetMonthlyCategories({ month, year });
  const categories = (data?.data ?? []).filter((c): c is CategoryItem => c != null);
  const total = data?.meta?.totalExpenses ?? 0;

  const kids: Record<string, CategoryItem[]> = {};
  for (const c of categories) {
    if (!c.isParent && c.parentId && c.amount > 0) (kids[c.parentId] ??= []).push(c);
  }
  for (const k of Object.keys(kids)) kids[k].sort((a, b) => b.amount - a.amount);
  const parents = categories.filter((c) => c.isParent && c.amount > 0).sort((a, b) => b.amount - a.amount);
  const hasKids = parents.some((p) => (kids[p.id]?.length ?? 0) > 0);
  const showSkeleton = loading && !data;

  const select = (category: CategoryItem, ids: string[]) => setSelected({ category, categoryIds: ids });

  return (
    <InsightCard
      title="All categories"
      right={<MonthStepper month={month} year={year} onPrev={prev} onNext={next} />}
    >
      {showSkeleton ? (
        <View className="gap-3">
          {[0, 1, 2].map((i) => (
            <View key={i} className="flex-row items-center gap-3">
              <Skeleton width={32} height={32} radius={10} />
              <View className="flex-1 gap-1.5">
                <Skeleton width="45%" height={11} />
                <Skeleton width="100%" height={4} radius={2} />
              </View>
            </View>
          ))}
        </View>
      ) : parents.length === 0 ? (
        <View className="py-5 items-center gap-1.5">
          <DynamicIcon name="folder-open" size={26} color={C.outlineVariant} />
          <Text className="text-[13px] text-on-surface-variant">No spending this month</Text>
        </View>
      ) : (
        <>
          <View className="flex-row items-center justify-between">
            <Text className="text-[12px] text-on-surface-variant">
              Total <Text className="font-bold text-on-surface">{fmt(total)}</Text> · {parents.length}{" "}
              {parents.length === 1 ? "category" : "categories"}
            </Text>
            {hasKids ? (
              <TouchableOpacity
                onPress={() => setExpanded((v) => !v)}
                hitSlop={8}
                className="flex-row items-center gap-0.5"
              >
                <Text className="text-[11px] font-bold text-primary-bright">
                  {expanded ? "Hide sub" : "Sub-categories"}
                </Text>
                <DynamicIcon name={expanded ? "chevron-up" : "chevron-down"} size={12} color={C.primaryBright} />
              </TouchableOpacity>
            ) : null}
          </View>

          <View className="gap-3">
            {parents.slice(0, SHOWN).map((p, i) => {
              const color = categoryAccent(p, i);
              const tile = categoryTile(p, i);
              const share = total > 0 ? Math.min(p.amount / total, 1) : 0;
              const children = kids[p.id] ?? [];
              return (
                <View key={p.id} className="gap-1.5">
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => select(p, children.length ? children.map((c) => c.id).concat(p.id) : [p.id])}
                    className="flex-row items-center gap-3"
                  >
                    <View
                      className="w-8 h-8 rounded-[10px] items-center justify-center"
                      style={{ backgroundColor: tile.bg }}
                    >
                      <DynamicIcon name={p.icon ?? "folder"} size={15} color={tile.icon} />
                    </View>
                    <View className="flex-1 gap-1.5 min-w-0">
                      <View className="flex-row items-center gap-2">
                        <Text className="flex-1 text-[13px] font-semibold text-on-surface" numberOfLines={1}>
                          {p.name}
                        </Text>
                        <Text className="text-[11px] text-on-surface-variant">{percent(share)}</Text>
                        <Text className="text-[13px] font-bold text-on-surface">{fmt(p.amount)}</Text>
                      </View>
                      <View className="h-1 rounded-full bg-surface-high overflow-hidden">
                        <View style={{ width: `${share * 100}%`, height: "100%", borderRadius: 2, backgroundColor: color }} />
                      </View>
                    </View>
                  </TouchableOpacity>
                  {expanded && children.length > 0 ? (
                    <View className="pl-11 gap-1">
                      {children.map((c) => (
                        <TouchableOpacity
                          key={c.id}
                          activeOpacity={0.7}
                          onPress={() => select(c, [c.id])}
                          className="flex-row items-center gap-2 py-0.5"
                        >
                          <DynamicIcon name={c.icon ?? "tag"} size={11} color={isNearWhite(c.bgColor) || !c.bgColor ? categoryAccent(c, i) : c.bgColor} />
                          <Text className="flex-1 text-[12px] text-on-surface-variant" numberOfLines={1}>
                            {c.name}
                          </Text>
                          <Text className="text-[12px] font-semibold text-on-surface-variant">{fmt(c.amount)}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>

          {parents.length > SHOWN ? (
            <TouchableOpacity
              onPress={() => router.push({ pathname: "/analytics/categories", params: { month, year } })}
              activeOpacity={0.75}
              className="py-3 rounded-[14px] items-center bg-surface-high"
            >
              <Text className="text-[13px] font-bold text-primary-bright">All {parents.length} categories</Text>
            </TouchableOpacity>
          ) : null}
        </>
      )}

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <TouchableOpacity
          className="flex-1"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
          activeOpacity={1}
          onPress={() => setSelected(null)}
        />
        <View className="absolute bottom-0 left-0 right-0 rounded-t-3xl bg-surface-low">
          {selected ? (
            <CategoryDetailContent
              category={selected.category}
              categoryIds={selected.categoryIds}
              month={month}
              year={year}
              onClose={() => setSelected(null)}
            />
          ) : null}
        </View>
      </Modal>
    </InsightCard>
  );
}
