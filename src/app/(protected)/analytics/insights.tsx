/**
 * Insights board: a liveboard of KPIs and charts for a period (this month, last month, quarter,
 * year or custom), optionally compared with the previous period or the same one last year.
 * Most of it comes from one server query (insightsBoard); tap a tile, bar, slice, row or day to
 * open the matching transactions in History. Sections moved here from Home keep their own
 * queries: notes, this week and the month calendar are always about now; categories and tags
 * are per calendar month and follow the period's month (arrows browse from there).
 */
import { useApolloClient } from "@apollo/client/react";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "@/components/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { DatePicker } from "@/components/transaction/DateTimePicker";
import { InsightCard, Legend } from "@/components/insights/InsightCard";
import { categoryAccent, categoryTile } from "@/lib/categoryColor";
import { KpiTile } from "@/components/insights/KpiTile";
import { PaceChart } from "@/components/insights/PaceChart";
import { GroupedBars } from "@/components/insights/GroupedBars";
import { Donut } from "@/components/insights/Donut";
import { CalendarHeatmap, HourHeatmap, StackedBar } from "@/components/insights/Heatmaps";
import { MonthNotes } from "@/components/insights/MonthNotes";
import { ThisWeek } from "@/components/insights/ThisWeek";
import { MonthCategories } from "@/components/insights/MonthCategories";
import { MonthTags } from "@/components/insights/MonthTags";
import { MonthlyCalendarCard } from "@/components/home/MonthlyCalendarCard";
import {
  COMPARE_MODES,
  MAX_RANGE_DAYS,
  PERIOD_PRESETS,
  WEEKDAYS_SHORT,
  boardVariables,
  compareRange,
  dayParams,
  kpiDelta,
  monthParams,
  monthShort,
  percent,
  periodRange,
  rangeDays,
  rangeLabel,
  rangeParams,
  topWithOther,
  wholeMonths,
  type CompareMode,
  type DrillParams,
  type PeriodPreset,
  type Range,
} from "@/lib/insights";
import { useFormatMoney } from "@/lib/format-currency";
import { useGetCategories } from "@/services/gql/categories/categories.service";
import {
  useInsightsBoard,
  type InsightsBoard,
} from "@/services/gql/analytics/insightsBoard.service";
import { useColors } from "@/theme/colors";

type HistoryParams = Partial<DrillParams> & {
  categoryId?: string;
  personId?: string;
  accountId?: string;
  q?: string;
};

/** History with exactly these filters: `drill` makes it drop whatever filters and search it had. */
function openHistory(params: HistoryParams) {
  router.push({ pathname: "/transactions", params: { ...params, drill: String(Date.now()) } });
}

const pad = (n: number) => String(n).padStart(2, "0");

// ── Screen ────────────────────────────────────────────────────────────────────

export default function InsightsScreen() {
  const C = useColors();
  const fmt = useFormatMoney();
  const insets = useSafeAreaInsets();
  const topPad = insets.top || (Platform.OS === "ios" ? 44 : 24);
  const { width: winW } = useWindowDimensions();

  const [preset, setPreset] = useState<PeriodPreset>("month");
  const [custom, setCustom] = useState<Range | null>(null);
  const [compareMode, setCompareMode] = useState<CompareMode>("previous");
  const [showCustom, setShowCustom] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Recomputed once per day is enough; `today` keys the memo.
  const today = new Date().toDateString();
  const range = useMemo(() => periodRange(preset, new Date(), custom), [preset, custom, today]);
  // A period still under way compares to date (1–5 Dec vs 1–5 Nov), so the deltas are fair.
  const cmpRange = useMemo(() => compareRange(range, compareMode, new Date()), [range, compareMode, today]);
  const variables = useMemo(() => boardVariables(range, cmpRange), [range, cmpRange]);

  const { board, stale, loading, error, refetch } = useInsightsBoard(variables);

  // Category ids incl. sub-categories, since the board rolls spend up to top-level categories.
  const { categories: allCategories } = useGetCategories({ limit: 500, sort: "name" });
  const withChildren = useMemo(() => {
    const kids: Record<string, string[]> = {};
    for (const c of allCategories ?? []) {
      const parentId = c.parent?.id;
      if (parentId) (kids[parentId] ??= []).push(c.id);
    }
    return (id: string) => [id, ...(kids[id] ?? [])].join(",");
  }, [allCategories]);

  const apollo = useApolloClient();
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetch(),
        // the sections with their own queries (notes, week, calendar, categories, tags)
        apollo.refetchQueries({
          include: ["Insights", "GetWeeklyExpenses", "GetMonthlyCalendar", "GetMonthlyCategories", "GetMonthlyTags"],
        }),
      ]);
    } catch {
      // the error state shows it
    } finally {
      setRefreshing(false);
    }
  };

  const periodParams = rangeParams(range);
  const compareLabel = cmpRange ? rangeLabel(cmpRange) : null;
  const showError = !!error && (!board || stale);
  const showSkeleton = !showError && !board;

  return (
    <View className="flex-1 bg-surface">
      {/* Header */}
      <View style={{ paddingTop: topPad }} className="px-5 pb-3 bg-surface gap-3">
        <View className="flex-row items-center gap-3">
          <TouchableOpacity
            onPress={() => router.back()}
            activeOpacity={0.7}
            className="w-9 h-9 rounded-full items-center justify-center bg-surface-mid"
            accessibilityLabel="Back"
          >
            <DynamicIcon name="chevron-left" size={20} color={C.onSurface} />
          </TouchableOpacity>
          <View className="flex-1">
            <Text className="text-[19px] font-black tracking-[-0.4px] text-on-surface">Insights</Text>
            <Text className="text-[12px] font-semibold text-on-surface-variant" numberOfLines={1}>
              {rangeLabel(range)}
              {compareLabel ? ` vs ${compareLabel}` : ""}
            </Text>
          </View>
          {loading && board ? (
            <Text className="text-[11px] font-semibold text-on-surface-variant">Updating…</Text>
          ) : null}
        </View>

        {/* Period chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {PERIOD_PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <TouchableOpacity
                key={p.key}
                activeOpacity={0.75}
                onPress={() => (p.key === "custom" ? setShowCustom(true) : setPreset(p.key))}
                className={`px-3.5 py-1.5 rounded-full ${active ? "bg-primary-bright" : "bg-surface-mid"}`}
              >
                <Text
                  className={`text-[12px] font-bold ${active ? "" : "text-on-surface-variant"}`}
                  style={active ? { color: "#ffffff" } : undefined}
                >
                  {p.key === "custom" && preset === "custom" ? rangeLabel(range) : p.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Compare toggle */}
        <View className="flex-row items-center gap-1.5">
          <DynamicIcon name="git-compare-arrows" size={13} color={C.onSurfaceVariant} />
          {COMPARE_MODES.map((m) => {
            const active = compareMode === m.key;
            return (
              <TouchableOpacity
                key={m.key}
                activeOpacity={0.75}
                onPress={() => setCompareMode(m.key)}
                className={`px-2.5 py-1 rounded-full ${active ? "bg-surface-high" : ""}`}
              >
                <Text
                  className={`text-[11px] font-bold ${active ? "text-primary-bright" : "text-on-surface-variant"}`}
                >
                  {m.key === "none" ? "Off" : m.key === "previous" ? "Previous" : "Last year"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 32 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {showError ? (
          <ErrorState message={error?.message} onRetry={() => refetch().catch(() => {})} />
        ) : showSkeleton ? (
          <BoardSkeleton tileW={(winW - 32 - 8) / 2} />
        ) : board ? (
          <View style={{ gap: 12, opacity: stale ? 0.5 : 1 }}>
            <Board
              board={board}
              range={range}
              compareLabel={compareLabel}
              periodParams={periodParams}
              tileW={(winW - 32 - 8) / 2}
              fmt={fmt}
              categoryIds={withChildren}
            />
          </View>
        ) : null}
      </ScrollView>

      <CustomRangeSheet
        visible={showCustom}
        initial={custom ?? range}
        onClose={() => setShowCustom(false)}
        onApply={(r) => {
          setCustom(r);
          setPreset("custom");
          setShowCustom(false);
        }}
      />
    </View>
  );
}

// ── Board ─────────────────────────────────────────────────────────────────────

type Fmt = (n: number | null | undefined) => string;

function Board({
  board,
  range,
  compareLabel,
  periodParams,
  tileW,
  fmt,
  categoryIds,
}: {
  board: InsightsBoard;
  range: Range;
  compareLabel: string | null;
  periodParams: DrillParams;
  tileW: number;
  fmt: Fmt;
  categoryIds: (id: string) => string;
}) {
  const C = useColors();
  const k = board.kpis;
  const ck = board.compareKpis;
  const empty = k.count === 0 && board.months.every((m) => m.count === 0);

  // Always about now, whatever the period: notes, this week, the month calendar.
  const current = (
    <>
      <MonthNotes />
      <ThisWeek fmt={fmt} />
      <MonthlyCalendarCard variant="insights" />
    </>
  );

  if (empty) {
    return (
      <>
        <View className="py-16 items-center gap-2">
          <DynamicIcon name="chart-column" size={40} color={C.outlineVariant} />
          <Text className="text-[15px] font-bold text-on-surface">Nothing here yet</Text>
          <Text className="text-[13px] text-on-surface-variant text-center px-8">
            No transactions in {rangeLabel(range)}. Try another period.
          </Text>
        </View>
        {current}
      </>
    );
  }

  const kpis = [
    { key: "spent" as const, label: "Spent", value: fmt(k.spent), spark: board.sparks.spent, color: C.tertiary },
    { key: "received" as const, label: "Received", value: fmt(k.received), spark: board.sparks.received, color: C.secondary },
    { key: "net" as const, label: "Net", value: fmt(k.net), spark: board.sparks.net, color: C.primaryBright },
    { key: "savingsRate" as const, label: "Savings rate", value: percent(k.savingsRate), spark: null, color: C.secondary },
    { key: "avgPerDay" as const, label: "Avg spend / day", value: fmt(k.avgPerDay), spark: null, color: C.tertiary },
    { key: "count" as const, label: "Transactions", value: String(k.count), spark: board.sparks.count, color: C.primary },
  ];

  return (
    <>
      {/* KPIs */}
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        {kpis.map((t) => (
          <KpiTile
            key={t.key}
            label={t.label}
            value={t.value}
            delta={ck ? kpiDelta(t.key, k[t.key], ck[t.key]) : null}
            spark={t.spark}
            sparkColor={t.color}
            width={tileW}
            onPress={() => openHistory(periodParams)}
          />
        ))}
      </View>
      {k.moved > 0 ? (
        <Text className="text-[11px] text-on-surface-variant px-1">
          {fmt(k.moved)} moved between your own accounts (not counted as spend).
        </Text>
      ) : null}

      {current}

      {/* Month pace */}
      {board.pace ? (
        <InsightCard
          title="Month pace"
          hint={board.pace.projected != null && board.period.isCurrent ? `On track for ${fmt(board.pace.projected)}` : undefined}
        >
          <PaceChart
            pace={board.pace}
            monthDays={board.period.days}
            label={rangeLabel(range)}
            compareLabel={compareLabel}
          />
          {board.pace.usualTotal != null ? (
            <Text className="text-[12px] text-on-surface-variant">
              A usual month ends around{" "}
              <Text className="font-bold text-on-surface">{fmt(board.pace.usualTotal)}</Text>
              {board.pace.projected != null && board.period.isCurrent ? (
                <>
                  {" "}— you're{" "}
                  <Text
                    className="font-bold"
                    style={{ color: board.pace.projected > board.pace.usualTotal ? C.tertiary : C.secondary }}
                  >
                    {board.pace.projected > board.pace.usualTotal ? "above" : "below"}
                  </Text>{" "}
                  it.
                </>
              ) : (
                "."
              )}
            </Text>
          ) : null}
        </InsightCard>
      ) : null}

      {/* Last 12 months */}
      <InsightCard title="Last 12 months" hint="Tap a month">
        <GroupedBars
          groups={board.months.map((m) => ({ key: m.month, label: monthShort(m.month), a: m.out, b: m.in }))}
          colorA={C.tertiary}
          colorB={C.secondary}
          highlight={board.months.length - 1}
          onPressGroup={(i) => openHistory(monthParams(board.months[i].month))}
        />
        <Legend
          items={[
            { label: "Spent", color: C.tertiary },
            { label: "Received", color: C.secondary },
          ]}
        />
        <MonthTable months={board.months} fmt={fmt} />
      </InsightCard>

      {/* What changed */}
      {board.compare && board.movers.length > 0 ? (
        <InsightCard title="What changed" hint={compareLabel ? `vs ${compareLabel}` : undefined}>
          <View className="gap-2.5">
            {board.movers.map((m) => {
              const up = m.diff > 0;
              return (
                <TouchableOpacity
                  key={m.id}
                  activeOpacity={0.7}
                  onPress={() => openHistory({ ...periodParams, categoryId: categoryIds(m.id) })}
                  className="flex-row items-center gap-3"
                >
                  <View
                    className="w-8 h-8 rounded-[10px] items-center justify-center"
                    style={{ backgroundColor: `${up ? C.tertiary : C.secondary}22` }}
                  >
                    <DynamicIcon
                      name={up ? "trending-up" : "trending-down"}
                      size={15}
                      color={up ? C.tertiary : C.secondary}
                    />
                  </View>
                  <View className="flex-1 min-w-0">
                    <Text className="text-[13px] font-bold text-on-surface" numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text className="text-[11px] text-on-surface-variant" numberOfLines={1}>
                      {fmt(m.compareAmount)} → {fmt(m.amount)}
                    </Text>
                  </View>
                  <Text className="text-[13px] font-extrabold" style={{ color: up ? C.tertiary : C.secondary }}>
                    {up ? "+" : "−"}
                    {fmt(Math.abs(m.diff))}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </InsightCard>
      ) : null}

      {/* Year vs year */}
      <YearVsYear yoy={board.yoy} fmt={fmt} />

      {/* Where it went */}
      {board.categories.length > 0 ? (
        <WhereItWent
          categories={board.categories}
          total={k.spent}
          hasCompare={!!board.compare}
          fmt={fmt}
          onPress={(id) => openHistory({ ...periodParams, categoryId: categoryIds(id) })}
        />
      ) : null}

      {/* All categories (per calendar month) */}
      <MonthCategories range={range} fmt={fmt} />

      {/* Payees */}
      {board.payees.length > 0 || board.newPayees.length > 0 ? (
        <Payees board={board} fmt={fmt} periodParams={periodParams} />
      ) : null}

      {/* Tags (per calendar month) */}
      <MonthTags range={range} fmt={fmt} />

      {/* When you spend */}
      <InsightCard title="When you spend">
        <HourHeatmap cells={board.heatmap.cells} slots={board.heatmap.slots} color={C.tertiary} />
        {board.heatmap.busiest ? (
          <Text className="text-[12px] text-on-surface-variant">
            Busiest:{" "}
            <Text className="font-bold text-on-surface">
              {WEEKDAYS_SHORT[board.heatmap.busiest.weekday] ?? ""}{" "}
              {board.heatmap.slots[board.heatmap.busiest.slot] ?? ""}h
            </Text>{" "}
            · {percent(board.heatmap.busiest.share)} of spend
          </Text>
        ) : null}
        {board.heatmap.skipped ? (
          <Text className="text-[11px] text-on-surface-variant">
            {board.heatmap.skipped} without a time left out.
          </Text>
        ) : null}
      </InsightCard>

      {/* By account */}
      {board.accounts.length > 0 ? (
        <ByAccount accounts={board.accounts} fmt={fmt} periodParams={periodParams} />
      ) : null}

      {/* Fixed costs + People */}
      <View className="flex-row" style={{ gap: 8 }}>
        <View style={{ width: tileW }} className="rounded-2xl p-3.5 gap-1.5 bg-surface-mid">
          <View className="flex-row items-center gap-1.5">
            <DynamicIcon name="repeat" size={13} color={C.onSurfaceVariant} />
            <Text className="text-[10px] font-extrabold tracking-[1.4px] uppercase text-on-surface-variant">
              Fixed costs
            </Text>
          </View>
          <Text className="text-[17px] font-black text-on-surface" numberOfLines={1} adjustsFontSizeToFit>
            {fmt(board.fixed.total)}
            <Text className="text-[11px] font-semibold text-on-surface-variant"> /mo</Text>
          </Text>
          <Text className="text-[11px] text-on-surface-variant">
            {board.fixed.count} bill{board.fixed.count === 1 ? "" : "s"}
            {board.fixed.share != null ? ` · ${percent(board.fixed.share)} of spend` : ""}
          </Text>
          {board.fixed.items.slice(0, 3).map((i, idx) => (
            <View key={`${idx}-${i.name}`} className="flex-row items-center justify-between gap-1">
              <Text className="flex-1 text-[11px] text-on-surface" numberOfLines={1}>
                {i.name}
              </Text>
              <Text className="text-[11px] font-semibold text-on-surface-variant">{fmt(i.amount)}</Text>
            </View>
          ))}
        </View>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => router.push("/analytics/people")}
          style={{ width: tileW }}
          className="rounded-2xl p-3.5 gap-1.5 bg-surface-mid"
        >
          <View className="flex-row items-center gap-1.5">
            <DynamicIcon name="users" size={13} color={C.onSurfaceVariant} />
            <Text className="text-[10px] font-extrabold tracking-[1.4px] uppercase text-on-surface-variant">
              People
            </Text>
          </View>
          <Text className="text-[17px] font-black text-on-surface" numberOfLines={1} adjustsFontSizeToFit>
            {fmt(board.people.open)}
          </Text>
          <Text className="text-[11px] text-on-surface-variant">
            open with {board.people.openPeople} {board.people.openPeople === 1 ? "person" : "people"}
          </Text>
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] text-on-surface">Lent</Text>
            <Text className="text-[11px] font-semibold text-on-surface-variant">{fmt(board.people.lent)}</Text>
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] text-on-surface">Got back</Text>
            <Text className="text-[11px] font-semibold text-on-surface-variant">{fmt(board.people.gotBack)}</Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Calendar */}
      {board.calendar.days.length > 0 ? (
        <InsightCard title="Last 26 weeks">
          <CalendarHeatmap
            days={board.calendar.days}
            color={C.tertiary}
            onPressDay={(d) => openHistory(dayParams(d))}
          />
          <Text className="text-[12px] text-on-surface-variant">
            <Text className="font-bold text-on-surface">{board.calendar.noSpendDays}</Text> no-spend days ·
            longest streak{" "}
            <Text className="font-bold text-on-surface">
              {board.calendar.longestNoSpendStreak} day{board.calendar.longestNoSpendStreak === 1 ? "" : "s"}
            </Text>
          </Text>
        </InsightCard>
      ) : null}

      <Text className="text-[11px] text-on-surface-variant text-center pt-1">
        Tap a tile, bar, slice or day to see its transactions.
      </Text>
    </>
  );
}

// ── Sections ──────────────────────────────────────────────────────────────────

/** Compact best / worst month line under the 12-month bars. */
function MonthTable({ months, fmt }: { months: InsightsBoard["months"]; fmt: Fmt }) {
  const withSpend = months.filter((m) => m.out > 0);
  if (withSpend.length < 2) return null;
  const top = withSpend.reduce((a, b) => (b.out > a.out ? b : a));
  const low = withSpend.reduce((a, b) => (b.out < a.out ? b : a));
  const avg = withSpend.reduce((s, m) => s + m.out, 0) / withSpend.length;
  return (
    <View className="flex-row justify-between">
      {[
        { label: "Highest", value: fmt(top.out), sub: monthShort(top.month, true) },
        { label: "Average", value: fmt(avg), sub: `${withSpend.length} months` },
        { label: "Lowest", value: fmt(low.out), sub: monthShort(low.month, true) },
      ].map((c) => (
        <View key={c.label} className="flex-1 gap-0.5">
          <Text className="text-[10px] font-semibold uppercase tracking-[0.8px] text-on-surface-variant">
            {c.label}
          </Text>
          <Text className="text-[13px] font-bold text-on-surface" numberOfLines={1} adjustsFontSizeToFit>
            {c.value}
          </Text>
          <Text className="text-[10px] text-on-surface-variant">{c.sub}</Text>
        </View>
      ))}
    </View>
  );
}

function YearVsYear({ yoy, fmt }: { yoy: InsightsBoard["yoy"]; fmt: Fmt }) {
  const C = useColors();
  const delta = kpiDelta("spent", yoy.thisYearToDate, yoy.lastYearToDate);
  const hasAny = yoy.months.some((m) => (m.thisYear ?? 0) > 0 || (m.lastYear ?? 0) > 0);
  if (!hasAny) return null;
  return (
    <InsightCard title={`${yoy.year} vs ${yoy.year - 1}`}>
      <View className="flex-row items-end gap-2">
        <Text className="text-[17px] font-black text-on-surface">{fmt(yoy.thisYearToDate)}</Text>
        <Text className="text-[12px] text-on-surface-variant pb-0.5">
          vs {fmt(yoy.lastYearToDate)} by this time last year
        </Text>
      </View>
      {delta && yoy.lastYearToDate > 0 ? (
        <Text
          className="text-[11px] font-bold -mt-2"
          style={{ color: delta.tone === "bad" ? C.tertiary : delta.tone === "good" ? C.secondary : C.onSurfaceVariant }}
        >
          {delta.text}
        </Text>
      ) : null}
      <GroupedBars
        groups={yoy.months.map((m) => ({
          key: String(m.month),
          label: monthShort(`${yoy.year}-${pad(m.month)}`).slice(0, 1),
          a: m.thisYear,
          b: m.lastYear,
        }))}
        colorA={C.primaryBright}
        colorB={C.outline}
        onPressGroup={(i) => {
          const m = yoy.months[i];
          if (m && m.thisYear != null) openHistory(monthParams(`${yoy.year}-${pad(m.month)}`));
        }}
      />
      <Legend
        items={[
          { label: String(yoy.year), color: C.primaryBright },
          { label: String(yoy.year - 1), color: C.outline },
        ]}
      />
    </InsightCard>
  );
}

function WhereItWent({
  categories,
  total,
  hasCompare,
  fmt,
  onPress,
}: {
  categories: InsightsBoard["categories"];
  total: number;
  hasCompare: boolean;
  fmt: Fmt;
  onPress: (id: string) => void;
}) {
  const C = useColors();
  const { items, other } = topWithOther(categories, 6);
  const segments = [
    ...items.map((c, i) => ({ value: c.amount, color: categoryAccent(c, i) })),
    ...(other > 0 ? [{ value: other, color: C.outlineVariant }] : []),
  ];
  const sum = total > 0 ? total : categories.reduce((s, c) => s + c.amount, 0);
  return (
    <InsightCard title="Where it went" hint={`${categories.length} categories`}>
      <View className="items-center">
        <Donut
          segments={segments}
          centerTop={fmt(sum)}
          centerBottom="spent"
          onPressSegment={(i) => { const id = items[i]?.id; if (id) onPress(id); }}
        />
      </View>
      <View className="gap-2">
        {items.map((c, i) => {
          const d = hasCompare ? kpiDelta("spent", c.amount, c.compareAmount) : null;
          return (
            <TouchableOpacity
              key={c.id ?? "none"}
              activeOpacity={0.7}
              disabled={!c.id}
              onPress={() => c.id && onPress(c.id)}
              className="flex-row items-center gap-2.5"
            >
              <View
                className="w-7 h-7 rounded-lg items-center justify-center"
                style={{ backgroundColor: categoryTile(c, i).bg }}
              >
                <DynamicIcon name={c.icon ?? "tag"} size={13} color={categoryTile(c, i).icon} />
              </View>
              <Text className="flex-1 text-[13px] font-semibold text-on-surface" numberOfLines={1}>
                {c.id ? c.name : "No category"}
              </Text>
              {d ? (
                <Text
                  className="text-[10px] font-bold"
                  style={{ color: d.tone === "bad" ? C.tertiary : d.tone === "good" ? C.secondary : C.onSurfaceVariant }}
                >
                  {d.text}
                </Text>
              ) : null}
              <Text className="text-[11px] text-on-surface-variant w-9 text-right">
                {sum > 0 ? percent(c.amount / sum) : ""}
              </Text>
              <Text className="text-[13px] font-bold text-on-surface">{fmt(c.amount)}</Text>
            </TouchableOpacity>
          );
        })}
        {other > 0 ? (
          <View className="flex-row items-center gap-2.5">
            <View className="w-7 h-7 rounded-lg items-center justify-center bg-surface-high">
              <DynamicIcon name="ellipsis" size={13} color={C.onSurfaceVariant} />
            </View>
            <Text className="flex-1 text-[13px] font-semibold text-on-surface-variant">
              {categories.length - items.length} more
            </Text>
            <Text className="text-[11px] text-on-surface-variant w-9 text-right">
              {sum > 0 ? percent(other / sum) : ""}
            </Text>
            <Text className="text-[13px] font-bold text-on-surface-variant">{fmt(other)}</Text>
          </View>
        ) : null}
      </View>
    </InsightCard>
  );
}

function Payees({ board, fmt, periodParams }: { board: InsightsBoard; fmt: Fmt; periodParams: DrillParams }) {
  const C = useColors();
  const max = Math.max(1, ...board.payees.map((p) => p.amount));
  const open = (p: { name: string; personId?: string | null }) =>
    openHistory(p.personId ? { ...periodParams, personId: p.personId } : { ...periodParams, q: p.name });
  return (
    <InsightCard title="Top payees">
      <View className="gap-2.5">
        {board.payees.map((p) => (
          <TouchableOpacity key={p.key} activeOpacity={0.7} onPress={() => open(p)} className="gap-1">
            <View className="flex-row items-center gap-2">
              {p.personId ? <DynamicIcon name="user" size={12} color={C.onSurfaceVariant} /> : null}
              <Text className="flex-1 text-[12px] font-semibold text-on-surface" numberOfLines={1}>
                {p.name}
              </Text>
              <Text className="text-[11px] text-on-surface-variant">×{p.count}</Text>
              <Text className="text-[12px] font-bold text-on-surface">{fmt(p.amount)}</Text>
            </View>
            <View className="h-1.5 rounded-full bg-surface-high overflow-hidden">
              <View
                className="h-full rounded-full"
                style={{ width: `${Math.max(2, (p.amount / max) * 100)}%`, backgroundColor: C.tertiary, opacity: 0.8 }}
              />
            </View>
          </TouchableOpacity>
        ))}
      </View>
      {board.newPayees.length > 0 ? (
        <View className="gap-2 pt-1">
          <View className="flex-row items-center gap-1.5">
            <DynamicIcon name="user-plus" size={12} color={C.onSurfaceVariant} />
            <Text className="text-[11px] font-bold text-on-surface-variant">New this period</Text>
          </View>
          <View className="flex-row flex-wrap" style={{ gap: 6 }}>
            {board.newPayees.map((p) => (
              <TouchableOpacity
                key={p.key}
                activeOpacity={0.7}
                onPress={() => open(p)}
                className="px-2.5 py-1 rounded-full bg-surface-high"
              >
                <Text className="text-[11px] font-semibold text-on-surface" numberOfLines={1}>
                  {p.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}
    </InsightCard>
  );
}

function ByAccount({
  accounts,
  fmt,
  periodParams,
}: {
  accounts: InsightsBoard["accounts"];
  fmt: Fmt;
  periodParams: DrillParams;
}) {
  const C = useColors();
  const { items, other } = topWithOther(accounts, 4);
  const total = accounts.reduce((s, a) => s + a.amount, 0);
  const colors = [C.primaryBright, "#f59e0b", "#8b5cf6", "#06b6d4"];
  return (
    <InsightCard title="By account">
      <StackedBar
        parts={[
          ...items.map((a, i) => ({ key: a.id, value: a.amount, color: colors[i % colors.length] })),
          ...(other > 0 ? [{ key: "other", value: other, color: C.outlineVariant }] : []),
        ]}
      />
      <View className="gap-2">
        {items.map((a, i) => (
          <TouchableOpacity
            key={a.id}
            activeOpacity={0.7}
            onPress={() => openHistory({ ...periodParams, accountId: a.id })}
            className="flex-row items-center gap-2"
          >
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors[i % colors.length] }} />
            <Text className="flex-1 text-[13px] font-semibold text-on-surface" numberOfLines={1}>
              {a.name}
            </Text>
            <Text className="text-[11px] text-on-surface-variant w-9 text-right">
              {total > 0 ? percent(a.amount / total) : ""}
            </Text>
            <Text className="text-[13px] font-bold text-on-surface">{fmt(a.amount)}</Text>
          </TouchableOpacity>
        ))}
        {other > 0 ? (
          <View className="flex-row items-center gap-2">
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.outlineVariant }} />
            <Text className="flex-1 text-[13px] font-semibold text-on-surface-variant">
              {accounts.length - items.length} more
            </Text>
            <Text className="text-[13px] font-bold text-on-surface-variant">{fmt(other)}</Text>
          </View>
        ) : null}
      </View>
    </InsightCard>
  );
}

// ── States ────────────────────────────────────────────────────────────────────

function BoardSkeleton({ tileW }: { tileW: number }) {
  return (
    <View style={{ gap: 12 }}>
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={{ width: tileW }} className="rounded-2xl p-3.5 gap-2 bg-surface-mid">
            <Skeleton width="50%" height={10} />
            <Skeleton width="80%" height={16} />
            <Skeleton width="35%" height={10} />
            <Skeleton width="100%" height={22} radius={6} />
          </View>
        ))}
      </View>
      {[180, 200, 220].map((h, i) => (
        <View key={i} className="rounded-2xl p-4 gap-3 bg-surface-mid">
          <Skeleton width="35%" height={10} />
          <Skeleton width="100%" height={h - 40} radius={10} />
        </View>
      ))}
    </View>
  );
}

function ErrorState({ message, onRetry }: { message?: string; onRetry: () => void }) {
  const C = useColors();
  return (
    <View className="py-16 items-center gap-3 px-6">
      <DynamicIcon name="cloud-off" size={40} color={C.outlineVariant} />
      <Text className="text-[15px] font-bold text-on-surface">Couldn't load insights</Text>
      {message ? (
        <Text className="text-[12px] text-on-surface-variant text-center" numberOfLines={3}>
          {message}
        </Text>
      ) : null}
      <TouchableOpacity onPress={onRetry} activeOpacity={0.8} className="px-5 py-2.5 rounded-full bg-primary-bright">
        <Text className="text-[13px] font-bold" style={{ color: "#ffffff" }}>
          Try again
        </Text>
      </TouchableOpacity>
    </View>
  );
}

// ── Custom range ──────────────────────────────────────────────────────────────

function CustomRangeSheet({
  visible,
  initial,
  onClose,
  onApply,
}: {
  visible: boolean;
  initial: Range;
  onClose: () => void;
  onApply: (r: Range) => void;
}) {
  const insets = useSafeAreaInsets();
  const [from, setFrom] = useState<Date | null>(initial.from);
  const [to, setTo] = useState<Date | null>(initial.to);

  // Reset to the current range each time the sheet opens.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setFrom(initial.from);
      setTo(initial.to);
    }
  }

  const candidate = from && to ? periodRange("custom", new Date(), { from, to }) : null;
  const tooLong = candidate ? rangeDays(candidate) > MAX_RANGE_DAYS : false;
  const months = candidate ? wholeMonths(candidate) : 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity
        className="flex-1"
        style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
        activeOpacity={1}
        onPress={onClose}
      />
      <View
        className="absolute bottom-0 left-0 right-0 rounded-t-3xl bg-surface-low px-5 pt-3 gap-3"
        style={{ paddingBottom: insets.bottom + 16 }}
      >
        <View className="items-center pb-1">
          <View className="w-9 h-1 rounded-full bg-outline-variant" />
        </View>
        <Text className="text-[16px] font-black text-on-surface">Custom period</Text>
        <View className="gap-1.5">
          <Text className="text-[10px] font-semibold uppercase tracking-[0.5px] text-on-surface-variant px-1">
            From
          </Text>
          <DatePicker value={from} placeholder="Start date" onChange={setFrom} />
        </View>
        <View className="gap-1.5">
          <Text className="text-[10px] font-semibold uppercase tracking-[0.5px] text-on-surface-variant px-1">
            To
          </Text>
          <DatePicker value={to} placeholder="End date" onChange={setTo} />
        </View>
        <Text className="text-[12px] text-on-surface-variant px-1">
          {candidate
            ? tooLong
              ? `Pick at most ${MAX_RANGE_DAYS} days.`
              : `${rangeLabel(candidate)} · ${rangeDays(candidate)} days${months === 1 ? " (month pace shown)" : ""}`
            : "Pick both dates."}
        </Text>
        <TouchableOpacity
          disabled={!candidate || tooLong}
          onPress={() => candidate && onApply(candidate)}
          activeOpacity={0.85}
          className="py-3 rounded-2xl items-center bg-primary-bright"
          style={{ opacity: !candidate || tooLong ? 0.5 : 1 }}
        >
          <Text className="text-[14px] font-bold" style={{ color: "#ffffff" }}>
            Show period
          </Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}
