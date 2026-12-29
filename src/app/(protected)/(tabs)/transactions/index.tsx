// cspell:ignore Swipeable
import { router, useLocalSearchParams, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { showAlert } from "@/components/ui/AlertDialog";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Reanimated, {
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "@/components/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { AccountAvatar } from "@/components/AccountAvatar";
import { UserAvatar } from "@/components/UserAvatar";
import { SortSheet } from "@/components/history/SortSheet";
import { FilterSheet } from "@/components/history/FilterSheet";
import {
  DEFAULT_FILTER,
  DEFAULT_SORT,
  countActiveFilters,
  formatAmountRange,
  formatDateShort,
  isDefaultSort,
  toSortString,
  type TxFilter,
  type TxSort,
} from "@/components/history/types";
import { useFormatMoney } from "@/lib/format-currency";
import {
  useGetTransactions,
  useDeleteTransaction,
  useSimilarTransactionIds,
} from "@/services/gql/transactions/transactions.service";
import { useGetCategories } from "@/services/gql/categories/categories.service";
import { useGetTags } from "@/services/gql/tags/tags.service";
import { useGetPeople } from "@/services/gql/people/people.service";
import { useGetAccounts } from "@/services/gql/accounts/accounts.service";
import { useHistoryTotals, useSearchSummary } from "@/services/gql/search/search.service";
import type { PeriodTotals } from "@/services/gql/search/search.service";
import { SearchSummaryPanel } from "@/components/history/SearchSummaryPanel";
import { exportTransactionsCsv } from "@/lib/export-transactions";
import {
  Transaction_type,
  Transaction_type_Input,
  type TransactionFieldsFragment,
  type Transaction_where,
  type GetTransactionsQuery,
} from "@/services/gql/types/graphql";
import { useColors } from "@/theme/colors";

// ── Constants ─────────────────────────────────────────────────────────────────

const PAGE_SIZE = 25;

// ── Helpers ───────────────────────────────────────────────────────────────────

function typeConfig(type: Transaction_type) {
  switch (type) {
    case Transaction_type.income:
      return { icon: "arrow-down-left", color: "#10b981" };
    case Transaction_type.transfer:
      return { icon: "arrow-right-left", color: "#6366f1" };
    default:
      return { icon: "arrow-up-right", color: "#ef4444" };
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const today = (x: Date) =>
    x.getDate() === now.getDate() &&
    x.getMonth() === now.getMonth() &&
    x.getFullYear() === now.getFullYear();
  const yesterday = (x: Date) => {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return (
      x.getDate() === y.getDate() &&
      x.getMonth() === y.getMonth() &&
      x.getFullYear() === y.getFullYear()
    );
  };
  if (today(d)) return "Today";
  if (yesterday(d)) return "Yesterday";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Ids of the user's categories, tags, people and accounts whose name contains the search. */
type NameMatches = { categories: string[]; tags: string[]; people: string[]; accounts: string[] };

function buildWhere(
  filter: TxFilter,
  search: string,
  similarIds: string[] = [],
  names: NameMatches = { categories: [], tags: [], people: [], accounts: [] },
): Transaction_where | undefined {
  const ands: Transaction_where[] = [];

  const q = search.trim();
  if (q) {
    // A typed amount ("7000", "₹45.50") also matches the transaction amount.
    const asAmount = /^₹?\s*\d+(\.\d{1,2})?$/.test(q) ? parseFloat(q.replace(/[₹\s]/g, "")) : NaN;
    ands.push({
      OR: [
        { title: { contains: q } },
        { note: { contains: q } },
        // Titles that mean the same thing ("coffee" → "Tea")
        ...(similarIds.length ? [{ id: { in: similarIds } }] : []),
        ...(names.categories.length ? [{ category: { in: names.categories } }] : []),
        ...(names.tags.length ? [{ tags: { in: names.tags } }] : []),
        ...(names.people.length
          ? [
              { person: { in: names.people } },
              { shares__person: { in: names.people } },
              { paidBy: { in: names.people } },
            ]
          : []),
        ...(names.accounts.length
          ? [{ account: { in: names.accounts } }, { toAccount: { in: names.accounts } }]
          : []),
        ...(Number.isFinite(asAmount) ? [{ amountValue: { equals: asAmount } }] : []),
      ],
    });
  }

  if (filter.types.length > 0) {
    ands.push({ type: { in: filter.types as Transaction_type_Input[] } });
  }
  if (filter.categories.length > 0) {
    ands.push({ category: { in: filter.categories } });
  }
  if (filter.tags.length > 0) {
    ands.push({ tags: { in: filter.tags } });
  }
  if (filter.people.length > 0) {
    // A person filter also matches expenses they share or paid for you
    ands.push({
      OR: [
        { person: { in: filter.people } },
        { shares__person: { in: filter.people } },
        { paidBy: { in: filter.people } },
      ],
    });
  }
  if (filter.accounts.length > 0) {
    ands.push({
      OR: [
        { account: { in: filter.accounts } },
        { toAccount: { in: filter.accounts } },
      ],
    });
  }
  if (filter.dateFrom) {
    ands.push({ date: { greater_than_equal: filter.dateFrom } });
  }
  if (filter.dateTo) {
    ands.push({ date: { less_than_equal: filter.dateTo } });
  }
  // amountValue: the amount as a number (amount itself is text).
  const min = parseFloat(filter.amountMin);
  const max = parseFloat(filter.amountMax);
  if (Number.isFinite(min)) {
    ands.push({ amountValue: { greater_than_equal: min } });
  }
  if (Number.isFinite(max)) {
    ands.push({ amountValue: { less_than_equal: max } });
  }

  if (ands.length === 0) return undefined;
  if (ands.length === 1) return ands[0];
  return { AND: ands };
}

/** "2026-11" when dateFrom–dateTo is exactly one local calendar month, else null. */
function monthOfRange(from: string, to: string): string | null {
  if (!from || !to) return null;
  const a = new Date(from);
  const b = new Date(to);
  const start = new Date(a.getFullYear(), a.getMonth(), 1).getTime();
  const end = new Date(a.getFullYear(), a.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
  if (a.getTime() !== start || b.getTime() !== end) return null;
  return `${a.getFullYear()}-${String(a.getMonth() + 1).padStart(2, "0")}`;
}

// ── Types ─────────────────────────────────────────────────────────────────────

type SwipeableRef = { current: SwipeableMethods | null };

type DaySummary = PeriodTotals;

/** A month's totals and how its spending compares with the month before. */
type MonthInfo = { label: string; totals: PeriodTotals | null; compare: string | null };

type ListItem =
  | { kind: "month"; month: MonthInfo; key: string }
  | { kind: "header"; title: string; weekday: string; key: string }
  | { kind: "summary"; summary: DaySummary; key: string }
  | {
      kind: "row";
      transaction: TransactionFieldsFragment;
      key: string;
      showDate?: boolean;
    };

// ── Swipe actions ──────────────────────────────────────────────────────────────

function RightActions({
  progress,
  onEdit,
  onDelete,
}: {
  progress: SharedValue<number>;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const C = useColors();
  const editStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(progress.value, [0, 1], [128, 0]) }],
  }));
  const deleteStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(progress.value, [0, 1], [64, 0]) }],
  }));

  return (
    <View style={{ flexDirection: "row", width: 128 }}>
      <Reanimated.View style={[editStyle, { flex: 1 }]}>
        <TouchableOpacity
          onPress={onEdit}
          activeOpacity={0.8}
          style={{
            flex: 1,
            backgroundColor: `${C.primary}22`,
            alignItems: "center",
            justifyContent: "center",
            gap: 3,
          }}
        >
          <DynamicIcon name="pencil" size={16} color={C.primary} />
          <Text style={{ fontSize: 11, color: C.primary, fontWeight: "700" }}>
            Edit
          </Text>
        </TouchableOpacity>
      </Reanimated.View>
      <Reanimated.View style={[deleteStyle, { flex: 1 }]}>
        <TouchableOpacity
          onPress={onDelete}
          activeOpacity={0.8}
          style={{
            flex: 1,
            backgroundColor: `${C.tertiary}22`,
            alignItems: "center",
            justifyContent: "center",
            gap: 3,
          }}
        >
          <DynamicIcon name="trash-2" size={16} color={C.tertiary} />
          <Text style={{ fontSize: 11, color: C.tertiary, fontWeight: "700" }}>
            Delete
          </Text>
        </TouchableOpacity>
      </Reanimated.View>
    </View>
  );
}

// ── TransactionRow ─────────────────────────────────────────────────────────────

function TransactionRow({
  transaction: t,
  openRef,
  onPress,
  onEdit,
  onDelete,
  showDate,
}: {
  transaction: TransactionFieldsFragment;
  openRef: SwipeableRef;
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
  showDate?: boolean;
}) {
  const C = useColors();
  const fmt = useFormatMoney();
  const swipeRef = useRef<SwipeableMethods>(null);
  const { icon, color } = typeConfig(t.type);
  const amount = parseFloat(t.amount);
  const isIncome = t.type === Transaction_type.income;
  const isTransfer = t.type === Transaction_type.transfer;
  const amountColor = isIncome ? "#10b981" : isTransfer ? "#6366f1" : "#ef4444";
  const catBg = t.category?.bgColor ?? "#f59e0b22";
  const catColor = t.category?.color ?? "#f59e0b";

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      onSwipeableWillOpen={() => {
        if (openRef.current && openRef.current !== swipeRef.current) {
          openRef.current.close();
        }
        openRef.current = swipeRef.current;
      }}
      renderRightActions={(progress) => (
        <RightActions
          progress={progress}
          onEdit={() => {
            swipeRef.current?.close();
            onEdit();
          }}
          onDelete={() => {
            swipeRef.current?.close();
            onDelete();
          }}
        />
      )}
    >
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.75}
        className="flex-row items-center gap-3 px-4 py-3 bg-surface-mid"
      >
        {/* Category icon with type badge */}
        <View style={{ position: "relative" }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              backgroundColor: catBg,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <DynamicIcon
              name={t.category?.icon ?? "receipt"}
              size={20}
              color={catColor}
            />
          </View>
          <View
            style={{
              position: "absolute",
              bottom: -2,
              right: -2,
              width: 16,
              height: 16,
              borderRadius: 8,
              backgroundColor: color,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1.5,
              borderColor: C.surfaceMid,
            }}
          >
            <DynamicIcon name={icon} size={8} color="#fff" />
          </View>
        </View>

        {/* Main info */}
        <View className="flex-1 min-w-0 gap-0.5">
          <Text
            className="text-[14px] font-semibold text-on-surface"
            numberOfLines={1}
          >
            {t.title}
          </Text>
          <View className="flex-row items-center gap-1.5 flex-wrap">
            {!t.account && t.paidBy && (
              <>
                <UserAvatar
                  id={t.paidBy.id}
                  name={t.paidBy.name}
                  avatarUrl={t.paidBy.avatar?.url}
                  size={14}
                  radius={7}
                />
                <Text
                  className="text-[11px] text-on-surface-variant"
                  numberOfLines={1}
                >
                  Paid by {t.paidBy.name}
                </Text>
              </>
            )}
            {t.account && (
              <>
                <AccountAvatar
                  avatarUrl={t.account.avatar?.url}
                  icon={t.account.icon}
                  bgColor={t.account.bgColor}
                  iconColor={t.account.color}
                  name={t.account.name}
                  size={14}
                />
                <Text
                  className="text-[11px] text-on-surface-variant"
                  numberOfLines={1}
                >
                  {t.account.name}
                </Text>
              </>
            )}
            {t.toAccount && (
              <>
                <DynamicIcon
                  name="arrow-right"
                  size={9}
                  color={C.outlineVariant}
                />
                <AccountAvatar
                  avatarUrl={t.toAccount.avatar?.url}
                  icon={t.toAccount.icon}
                  bgColor={t.toAccount.bgColor}
                  iconColor={t.toAccount.color}
                  name={t.toAccount.name}
                  size={14}
                />
                <Text
                  className="text-[11px] text-on-surface-variant"
                  numberOfLines={1}
                >
                  {t.toAccount.name}
                </Text>
              </>
            )}
          </View>
          {(t.tags?.length ?? 0) > 0 && (
            <View className="flex-row gap-1 flex-wrap mt-0.5">
              {t.tags!.slice(0, 3).map((tag) => (
                <View
                  key={tag.id}
                  className="flex-row items-center gap-0.5 px-1.5 py-0.5 rounded-full"
                  style={{
                    backgroundColor:
                      tag.bgColor ?? `${tag.color ?? C.outlineVariant}22`,
                  }}
                >
                  <DynamicIcon
                    name={tag.icon}
                    size={9}
                    color={tag.color ?? C.outlineVariant}
                  />
                  <Text
                    style={{
                      fontSize: 9,
                      color: tag.color ?? C.outlineVariant,
                      fontWeight: "600",
                    }}
                  >
                    {tag.name}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Amount + time + person */}
        <View className="items-end gap-0.5 shrink-0">
          <Text style={{ fontSize: 14, fontWeight: "700", color: amountColor }}>
            {fmt(amount)}
          </Text>
          {showDate ? (
            <Text className="text-[11px] text-on-surface-variant">
              {formatDate(t.date)}
            </Text>
          ) : (
            <Text className="text-[11px] text-on-surface-variant">
              {formatTime(t.date)}
            </Text>
          )}
          {t.person && (
            <View className="flex-row items-center gap-1 mt-0.5">
              <UserAvatar
                id={t.person.id}
                name={t.person.name}
                avatarUrl={t.person.avatar?.url}
                size={16}
                radius={8}
              />
              <Text
                className="text-[10px] text-on-surface-variant"
                numberOfLines={1}
              >
                {t.person.name}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    </ReanimatedSwipeable>
  );
}

// ── Date Group Header ─────────────────────────────────────────────────────────

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const pad2 = (n: number) => String(n).padStart(2, "0");
/** Local "2026-12-24". */
const dayKeyOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** Local "2026-12". */
const monthKeyOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;

/**
 * "12% less than Nov" for a month's spending against the month before. The current
 * month is compared with the month before up to the same day ("so far").
 */
function compareMonths(
  month: string,
  out: number,
  monthOut: Map<string, number>,
  dayOut: Map<string, number>,
): string | null {
  const [y, m] = month.split("-").map(Number);
  const prev = new Date(y, m - 2, 1);
  const prevKey = monthKeyOf(prev);
  const prevName = MONTH_NAMES[prev.getMonth()].slice(0, 3);
  const now = new Date();
  const current = month === monthKeyOf(now);
  let base = monthOut.get(prevKey) ?? 0;
  if (current) {
    base = 0;
    for (const [day, v] of dayOut) {
      if (day.startsWith(prevKey) && Number(day.slice(8)) <= now.getDate()) base += v;
    }
  }
  if (base <= 0) return null;
  const pct = Math.round(((out - base) / base) * 100);
  const suffix = current ? " so far" : "";
  if (pct === 0) return `Same as ${prevName}${suffix}`;
  return `${Math.abs(pct)}% ${pct < 0 ? "less" : "more"} than ${prevName}${suffix}`;
}

/** Month heading over the History list: name, totals and the change from last month. */
function MonthHeader({ month }: { month: MonthInfo }) {
  const C = useColors();
  const fmt = useFormatMoney();
  const t = month.totals;
  return (
    <View className="px-5 pt-6 pb-1">
      <View className="flex-row items-center justify-between" style={{ columnGap: 12 }}>
        <Text className="text-[17px] font-black tracking-[-0.3px] text-on-surface">{month.label}</Text>
        {t && (
          <View className="flex-row flex-wrap items-center justify-end" style={{ columnGap: 12, rowGap: 2, flexShrink: 1 }}>
            {t.out > 0 && (
              <View className="flex-row items-center gap-1" accessibilityLabel={`Paid out ${fmt(t.out)}`}>
                <DynamicIcon name="arrow-up-right" size={13} color="#ef4444" />
                <Text style={{ fontSize: 13, fontWeight: "800", color: "#ef4444" }}>{fmt(t.out)}</Text>
              </View>
            )}
            {t.in > 0 && (
              <View className="flex-row items-center gap-1" accessibilityLabel={`Received ${fmt(t.in)}`}>
                <DynamicIcon name="arrow-down-left" size={13} color="#10b981" />
                <Text style={{ fontSize: 13, fontWeight: "800", color: "#10b981" }}>{fmt(t.in)}</Text>
              </View>
            )}
          </View>
        )}
      </View>
      {t && (
        <Text className="text-[11px] mt-0.5" style={{ color: C.onSurfaceVariant }}>
          {t.count} transaction{t.count !== 1 ? "s" : ""}
          {month.compare ? ` · ${month.compare}` : ""}
        </Text>
      )}
    </View>
  );
}

function DateHeader({ title, weekday }: { title: string; weekday: string }) {
  const C = useColors();
  return (
    <View className="px-4 pt-4 pb-1.5 flex-row items-center gap-2">
      <Text className="text-[11px] font-bold uppercase tracking-[0.8px] text-on-surface-variant">
        {title}
      </Text>
      <View className="rounded-md px-1.5 py-[1px]" style={{ backgroundColor: C.surfaceMid }}>
        <Text className="text-[10px] font-semibold tracking-[0.8px] text-on-surface-variant">{weekday}</Text>
      </View>
    </View>
  );
}

/** Totals under a day's transactions: paid out, received, moved between own accounts. */
function DaySummaryRow({ summary }: { summary: DaySummary }) {
  const C = useColors();
  const fmt = useFormatMoney();
  const part = (icon: string, color: string, value: number, label: string) =>
    value > 0 ? (
      <View className="flex-row items-center gap-1" accessibilityLabel={`${label} ${fmt(value)}`}>
        <DynamicIcon name={icon} size={12} color={color} />
        <Text style={{ fontSize: 12, fontWeight: "700", color }}>{fmt(value)}</Text>
      </View>
    ) : null;
  return (
    <View
      className="mx-4 flex-row flex-wrap items-center justify-between px-4 py-2.5"
      style={{
        backgroundColor: C.surfaceLow,
        borderBottomLeftRadius: 16,
        borderBottomRightRadius: 16,
        rowGap: 4,
        columnGap: 10,
      }}
    >
      <Text className="text-[11px] font-semibold text-on-surface-variant">
        {summary.count} transaction{summary.count !== 1 ? "s" : ""}
      </Text>
      <View className="flex-row flex-wrap items-center" style={{ columnGap: 12, rowGap: 4 }}>
        {part("arrow-up-right", "#ef4444", summary.out, "Paid out")}
        {part("arrow-down-left", "#10b981", summary.in, "Received")}
        {part("arrow-left-right", "#6366f1", summary.moved, "Moved")}
      </View>
    </View>
  );
}

// ── Active Filters Bar ────────────────────────────────────────────────────────

function ActiveFiltersBar({
  filter,
  sort,
  onOpenFilter,
  onOpenSort,
  onClear,
}: {
  filter: TxFilter;
  sort: TxSort;
  onOpenFilter: () => void;
  onOpenSort: () => void;
  onClear: () => void;
}) {
  const C = useColors();
  const filterCount = countActiveFilters(filter);
  const hasSort = !isDefaultSort(sort);
  if (filterCount === 0 && !hasSort) return null;

  const SORT_LABELS: Record<string, string> = {
    date: "Date",
    amount: "Amount",
    title: "Description",
  };

  const chips: { label: string; color: string; onPress: () => void }[] = [];

  if (filter.types.length > 0) {
    chips.push({
      label: `${filter.types.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(", ")}`,
      color: "#f59e0b",
      onPress: onOpenFilter,
    });
  }
  if (filter.dateFrom || filter.dateTo) {
    const from = filter.dateFrom ? formatDateShort(filter.dateFrom) : "…";
    const to = filter.dateTo ? formatDateShort(filter.dateTo) : "…";
    chips.push({
      label: `${from} – ${to}`,
      color: "#06b6d4",
      onPress: onOpenFilter,
    });
  }
  const amountRange = formatAmountRange(filter);
  if (amountRange) {
    chips.push({
      label: amountRange,
      color: "#ef4444",
      onPress: onOpenFilter,
    });
  }
  if (filter.categories.length > 0) {
    chips.push({
      label: `${filter.categories.length} categor${filter.categories.length === 1 ? "y" : "ies"}`,
      color: "#8b5cf6",
      onPress: onOpenFilter,
    });
  }
  if (filter.tags.length > 0) {
    chips.push({
      label: `${filter.tags.length} tag${filter.tags.length === 1 ? "" : "s"}`,
      color: "#10b981",
      onPress: onOpenFilter,
    });
  }
  if (filter.people.length > 0) {
    chips.push({
      label: `${filter.people.length} ${filter.people.length === 1 ? "person" : "people"}`,
      color: "#f59e0b",
      onPress: onOpenFilter,
    });
  }
  if (filter.accounts.length > 0) {
    chips.push({
      label: `${filter.accounts.length} account${filter.accounts.length === 1 ? "" : "s"}`,
      color: "#6366f1",
      onPress: onOpenFilter,
    });
  }
  if (hasSort) {
    const dirIcon = sort.dir === "asc" ? "↑" : "↓";
    chips.push({
      label: `${SORT_LABELS[sort.field] ?? sort.field} ${dirIcon}`,
      color: C.primary,
      onPress: onOpenSort,
    });
  }

  return (
    <View className="flex-row items-center px-4 pb-2" style={{ gap: 6 }}>
      <FlatList
        horizontal
        data={chips}
        keyExtractor={(_, i) => String(i)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6 }}
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={item.onPress}
            activeOpacity={0.75}
            className="flex-row items-center px-2.5 py-1 rounded-full"
            style={{
              backgroundColor: `${item.color}20`,
              borderWidth: 1,
              borderColor: `${item.color}40`,
            }}
          >
            <Text
              style={{ fontSize: 11, fontWeight: "600", color: item.color }}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        )}
      />
      <TouchableOpacity
        onPress={onClear}
        activeOpacity={0.7}
        className="flex-row items-center gap-0.5 px-2 py-1 rounded-full shrink-0"
        style={{ backgroundColor: `${C.outlineVariant}22` }}
      >
        <DynamicIcon name="x" size={10} color={C.outlineVariant} />
        <Text
          style={{ fontSize: 11, color: C.outlineVariant, fontWeight: "600" }}
        >
          Clear
        </Text>
      </TouchableOpacity>
    </View>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function TransactionRowSkeleton() {
  return (
    <View className="flex-row items-center gap-3 px-4 py-3">
      <Skeleton width={44} height={44} radius={14} />
      <View className="flex-1 gap-2">
        <Skeleton width="55%" height={13} />
        <Skeleton width="40%" height={11} />
      </View>
      <View className="items-end gap-2">
        <Skeleton width={64} height={13} />
        <Skeleton width={36} height={11} />
      </View>
    </View>
  );
}

function TransactionListSkeleton() {
  return (
    <View>
      {[3, 2, 2].map((count, group) => (
        <View key={group}>
          <View className="px-4 pt-4 pb-1.5">
            <Skeleton width={70} height={10} />
          </View>
          <View className="bg-surface-mid rounded-2xl overflow-hidden mx-4">
            {Array.from({ length: count }).map((_, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <View className="mx-4" style={{ height: 1 }} />}
                <TransactionRowSkeleton />
              </React.Fragment>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

// ── Screen ─────────────────────────────────────────────────────────────────────

export default function HistoryScreen() {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const topPad = insets.top || (Platform.OS === "ios" ? 44 : 24);

  const { personId, accountId, dateFrom, dateTo, categoryId, tagId, q, focusSearch, drill } =
    useLocalSearchParams<{
      personId?: string;
      accountId?: string;
      dateFrom?: string;
      dateTo?: string;
      categoryId?: string;
      tagId?: string;
      /** Prefills the search (e.g. from an insight). */
      q?: string;
      /** "1": open with the search box focused (Home's search button). */
      focusSearch?: string;
      /**
       * A drill-down (e.g. from Insights): a fresh id per tap. The given params replace every
       * filter and the search instead of adding to what this mounted tab had before.
       */
      drill?: string;
    }>();
  const appliedDrill = useRef<string | undefined>(undefined);

  // Pre-apply filters when navigated from person/account/calendar/category/tag pages
  useFocusEffect(
    useCallback(() => {
      if (drill) {
        // Apply each drill once; coming back to the tab later keeps the user's own changes.
        if (drill === appliedDrill.current) return;
        appliedDrill.current = drill;
        setFilter({
          ...DEFAULT_FILTER,
          ...(personId ? { people: [personId] } : {}),
          ...(accountId ? { accounts: [accountId] } : {}),
          ...(dateFrom && dateTo ? { dateFrom, dateTo } : {}),
          ...(categoryId ? { categories: categoryId.split(",") } : {}),
          ...(tagId ? { tags: [tagId] } : {}),
        });
        setSearch(q ?? "");
        setShowSearch(!!q);
        return;
      }
      if (personId) setFilter((f) => ({ ...f, people: [personId] }));
      if (accountId) setFilter((f) => ({ ...f, accounts: [accountId] }));
      if (dateFrom && dateTo)
        setFilter((f) => ({ ...f, dateFrom, dateTo, datePreset: "" }));
      if (categoryId)
        setFilter((f) => ({ ...f, categories: categoryId.split(",") }));
      if (tagId) setFilter((f) => ({ ...f, tags: [tagId] }));
      if (q) {
        setSearch(q);
        setShowSearch(true);
      }
      if (focusSearch === "1") setShowSearch(true);
    }, [personId, accountId, dateFrom, dateTo, categoryId, tagId, q, focusSearch, drill]),
  );

  // ── UI state
  const [showSearch, setShowSearch] = useState(false);
  const [showSort, setShowSort] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const openSwipeable = useRef<SwipeableMethods | null>(null);

  // ── Query state
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [sort, setSort] = useState<TxSort>(DEFAULT_SORT);
  const [filter, setFilter] = useState<TxFilter>(DEFAULT_FILTER);

  // Debounce search → appliedSearch
  useEffect(() => {
    const t = setTimeout(() => setAppliedSearch(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  const { ids: similarIds } = useSimilarTransactionIds(appliedSearch);
  // Search also finds transactions by their category, tag, person or account name.
  const { categories: allCategories } = useGetCategories({ limit: 500, sort: "name" });
  const { tags: allTags } = useGetTags({ limit: 500, sort: "name" });
  const { people: allPeople } = useGetPeople({ limit: 500, sort: "name" });
  const { accounts: allAccounts } = useGetAccounts({ limit: 200, sort: "name" });
  const nameMatches = useMemo<NameMatches>(() => {
    const term = appliedSearch.trim().toLowerCase();
    const pick = (list?: { id: string; name?: string | null }[]) =>
      term.length < 2 ? [] : (list ?? []).filter((x) => x.name?.toLowerCase().includes(term)).map((x) => x.id);
    return {
      categories: pick(allCategories),
      tags: pick(allTags),
      people: pick(allPeople),
      accounts: pick(allAccounts),
    };
  }, [appliedSearch, allCategories, allTags, allPeople, allAccounts]);
  const where = buildWhere(filter, appliedSearch, similarIds, nameMatches);
  // Amount sorts on the server by amountValue (see toSortString), across all pages.
  const backendSortStr = toSortString(sort);

  const { data, transactions, loading, refetch, fetchMore } =
    useGetTransactions({
      limit: PAGE_SIZE,
      sort: backendSortStr,
      where,
    });
  const { deleteTransaction } = useDeleteTransaction();

  const sortedTransactions = transactions;

  // Totals over every match (server), shown while searching or filtering.
  const searching = !!appliedSearch.trim() || countActiveFilters(filter) > 0;
  const { summary, loading: summaryLoading } = useSearchSummary(
    where as Record<string, unknown> | undefined,
    !searching,
  );
  const selectedMonth = monthOfRange(filter.dateFrom, filter.dateTo);
  const pickMonth = (month: string) => {
    if (selectedMonth === month) {
      setFilter((f) => ({ ...f, dateFrom: "", dateTo: "", datePreset: "" }));
      return;
    }
    const [y, m] = month.split("-").map(Number);
    setFilter((f) => ({
      ...f,
      dateFrom: new Date(y, m - 1, 1).toISOString(),
      dateTo: new Date(y, m, 0, 23, 59, 59, 999).toISOString(),
      datePreset: "",
    }));
  };

  const hasNextPage = data?.hasNextPage ?? false;
  const currentPage = data?.page ?? 1;
  const filterCount = countActiveFilters(filter);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  const onLoadMore = useCallback(async () => {
    if (!hasNextPage || loadingMore || loading) return;
    setLoadingMore(true);
    try {
      await fetchMore({
        variables: {
          page: currentPage + 1,
          limit: PAGE_SIZE,
          sort: backendSortStr,
          where,
        },
        updateQuery(
          prev: GetTransactionsQuery,
          { fetchMoreResult }: { fetchMoreResult?: GetTransactionsQuery },
        ) {
          if (!fetchMoreResult?.Transactions) return prev;
          return {
            Transactions: {
              ...fetchMoreResult.Transactions,
              docs: [
                ...(prev.Transactions?.docs ?? []),
                ...fetchMoreResult.Transactions.docs,
              ],
            },
          };
        },
      });
    } catch {
      /* ignore */
    } finally {
      setLoadingMore(false);
    }
  }, [
    hasNextPage,
    loadingMore,
    loading,
    fetchMore,
    currentPage,
    backendSortStr,
    where,
  ]);

  const handleDelete = (t: TransactionFieldsFragment) => {
    showAlert({
      title: "Delete Transaction",
      message: `Delete "${t.title}"? This cannot be undone.`,
      buttons: [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteTransaction(t.id);
            } catch (err: any) {
              showAlert({
                title: "Error",
                message: err?.message ?? "Could not delete.",
              });
            }
          },
        },
      ],
    });
  };

  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    setExporting(true);
    try {
      await exportTransactionsCsv(where as Record<string, unknown> | undefined);
    } catch (err: any) {
      showAlert({ title: "Could not export", message: err?.message ?? "Something went wrong." });
    } finally {
      setExporting(false);
    }
  };

  const clearAll = () => {
    setFilter(DEFAULT_FILTER);
    setSort(DEFAULT_SORT);
    setSearch("");
  };

  // ── Build list — grouped by date only when sorting by date
  const groupByDate = sort.field === "date";
  const listItems: ListItem[] = [];
  const displayTransactions = sortedTransactions ?? transactions;

  // Exact totals for the loaded months (and the month before, for the comparison),
  // so a day or month split across pages still adds up. Until they load, the day
  // strips add up the loaded rows.
  const [totalsFrom, totalsTo] = useMemo(() => {
    if (!groupByDate || !displayTransactions?.length) return [null, null];
    let min = Infinity;
    let max = -Infinity;
    for (const t of displayTransactions) {
      const ms = new Date(t.date).getTime();
      if (ms < min) min = ms;
      if (ms > max) max = ms;
    }
    // A wrongly future-dated row (bank SMS with the wrong year) must not push the
    // range past this month; those rows keep their row sums.
    const last = new Date(Math.min(max, Date.now()));
    const to = new Date(last.getFullYear(), last.getMonth() + 1, 0, 23, 59, 59, 999);
    const first = new Date(min);
    let from = new Date(first.getFullYear(), first.getMonth() - 1, 1);
    // The server takes at most ~13 months per call; older months fall back to row sums.
    const earliest = new Date(last.getFullYear(), last.getMonth() - 12, 1);
    if (from < earliest) from = earliest;
    if (from > to) return [null, null];
    return [from.toISOString(), to.toISOString()];
  }, [groupByDate, displayTransactions]);
  const historyTotals = useHistoryTotals(
    where as Record<string, unknown> | undefined,
    totalsFrom,
    totalsTo,
  );
  const exact = useMemo(() => {
    const days = new Map<string, PeriodTotals>();
    const months = new Map<string, PeriodTotals>();
    const dayOut = new Map<string, number>();
    const monthOut = new Map<string, number>();
    for (const d of historyTotals?.days ?? []) {
      days.set(d.day, d);
      dayOut.set(d.day, d.out);
    }
    for (const m of historyTotals?.months ?? []) {
      months.set(m.month, m);
      monthOut.set(m.month, m.out);
    }
    return { days, months, dayOut, monthOut };
  }, [historyTotals]);

  if (groupByDate) {
    const groupMap = new Map<string, TransactionFieldsFragment[]>();
    for (const t of displayTransactions ?? []) {
      const key = formatDate(t.date);
      if (!groupMap.has(key)) groupMap.set(key, []);
      groupMap.get(key)!.push(t);
    }
    let lastMonth = "";
    for (const [title, group] of groupMap) {
      const first = new Date(group[0].date);
      const monthKey = monthKeyOf(first);
      if (monthKey !== lastMonth) {
        lastMonth = monthKey;
        const totals = exact.months.get(monthKey) ?? null;
        listItems.push({
          kind: "month",
          month: {
            label: `${MONTH_NAMES[first.getMonth()]} ${first.getFullYear()}`,
            totals,
            compare: totals ? compareMonths(monthKey, totals.out, exact.monthOut, exact.dayOut) : null,
          },
          key: `m-${monthKey}`,
        });
      }
      const weekday = WEEKDAYS[first.getDay()];
      listItems.push({ kind: "header", title, weekday, key: `h-${title}` });
      const summary: DaySummary = { count: group.length, out: 0, in: 0, moved: 0 };
      for (const t of group) {
        listItems.push({ kind: "row", transaction: t, key: t.id });
        const amt = parseFloat(t.amount) || 0;
        if (t.type === Transaction_type.income) summary.in += amt;
        else if (t.type === Transaction_type.transfer) summary.moved += amt;
        else summary.out += amt;
      }
      listItems.push({
        kind: "summary",
        summary: exact.days.get(dayKeyOf(first)) ?? summary,
        key: `s-${title}`,
      });
    }
  } else {
    for (const t of displayTransactions ?? []) {
      listItems.push({
        kind: "row",
        transaction: t,
        key: t.id,
        showDate: true,
      });
    }
  }

  const showSkeleton = loading && !transactions;
  const isEmpty =
    !loading && (!displayTransactions || displayTransactions.length === 0);

  return (
    <View className="flex-1 bg-surface">
      <StatusBar style="auto" />

      {/* Header */}
      <View style={{ paddingTop: topPad }} className="px-5 pb-2 bg-surface">
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-[22px] font-black tracking-[-0.5px] text-on-surface">
              History
            </Text>
            {!loading && (data?.totalDocs ?? 0) > 0 && (
              <Text className="text-[12px] text-on-surface-variant mt-0.5">
                {data!.totalDocs} transaction{data!.totalDocs !== 1 ? "s" : ""}
              </Text>
            )}
          </View>

          {/* Action buttons */}
          <View className="flex-row items-center gap-1">
            {/* Search */}
            <TouchableOpacity
              onPress={() => {
                setShowSearch((v) => !v);
                if (showSearch) setSearch("");
              }}
              activeOpacity={0.7}
              className="w-9 h-9 rounded-full items-center justify-center"
              style={{
                backgroundColor: showSearch ? `${C.primary}22` : C.surfaceMid,
              }}
            >
              <DynamicIcon
                name={showSearch ? "search-x" : "search"}
                size={17}
                color={showSearch ? C.primary : C.onSurface}
              />
            </TouchableOpacity>

            {/* Filter */}
            <View style={{ position: "relative" }}>
              <TouchableOpacity
                onPress={() => setShowFilter(true)}
                activeOpacity={0.7}
                className="w-9 h-9 rounded-full items-center justify-center"
                style={{
                  backgroundColor:
                    filterCount > 0 ? `${C.primary}22` : C.surfaceMid,
                }}
              >
                <DynamicIcon
                  name="sliders-horizontal"
                  size={17}
                  color={filterCount > 0 ? C.primary : C.onSurface}
                />
              </TouchableOpacity>
              {filterCount > 0 && (
                <View
                  style={{
                    position: "absolute",
                    top: 0,
                    right: 0,
                    minWidth: 16,
                    height: 16,
                    borderRadius: 8,
                    backgroundColor: C.primary,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 3,
                  }}
                >
                  <Text
                    style={{ fontSize: 9, fontWeight: "800", color: "#fff" }}
                  >
                    {filterCount}
                  </Text>
                </View>
              )}
            </View>

            {/* Export what's listed */}
            <TouchableOpacity
              onPress={handleExport}
              disabled={exporting}
              activeOpacity={0.7}
              className="w-9 h-9 rounded-full items-center justify-center"
              style={{ backgroundColor: C.surfaceMid }}
              accessibilityLabel="Export as CSV"
            >
              {exporting ? (
                <ActivityIndicator size="small" color={C.primary} />
              ) : (
                <DynamicIcon name="download" size={17} color={C.onSurface} />
              )}
            </TouchableOpacity>

            {/* Sort */}
            <TouchableOpacity
              onPress={() => setShowSort(true)}
              activeOpacity={0.7}
              className="w-9 h-9 rounded-full items-center justify-center"
              style={{
                backgroundColor: !isDefaultSort(sort)
                  ? `${C.primary}22`
                  : C.surfaceMid,
              }}
            >
              <DynamicIcon
                name="arrow-up-down"
                size={17}
                color={!isDefaultSort(sort) ? C.primary : C.onSurface}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Search bar */}
        {showSearch && (
          <View
            className="flex-row items-center gap-2.5 px-3.5 rounded-xl mt-3"
            style={{ height: 42, backgroundColor: C.surfaceMid }}
          >
            <DynamicIcon name="search" size={15} color={C.outlineVariant} />
            <TextInput
              className="flex-1 text-[14px] text-on-surface"
              placeholderTextColor={C.outlineVariant}
              placeholder="Search transactions…"
              value={search}
              onChangeText={setSearch}
              autoFocus
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {search.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearch("")}
                activeOpacity={0.7}
              >
                <DynamicIcon name="x" size={15} color={C.outline} />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Active filter chips */}
      <ActiveFiltersBar
        filter={filter}
        sort={sort}
        onOpenFilter={() => setShowFilter(true)}
        onOpenSort={() => setShowSort(true)}
        onClear={clearAll}
      />

      {/* List */}
      {showSkeleton ? (
        <TransactionListSkeleton />
      ) : isEmpty ? (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            paddingHorizontal: 24,
          }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          <View
            className="w-16 h-16 rounded-full items-center justify-center"
            style={{ backgroundColor: `${C.outlineVariant}33` }}
          >
            <DynamicIcon name="receipt" size={30} color={C.outlineVariant} />
          </View>
          <Text className="text-[15px] font-semibold text-on-surface-variant">
            {filterCount > 0 || appliedSearch
              ? "No matching transactions"
              : "No transactions yet"}
          </Text>
          {(filterCount > 0 || appliedSearch) && (
            <TouchableOpacity
              onPress={clearAll}
              activeOpacity={0.75}
              className="px-4 py-2 rounded-xl"
              style={{ backgroundColor: C.surfaceMid }}
            >
              <Text className="text-[13px] font-semibold text-on-surface">
                Clear filters
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      ) : (
        <FlatList
          data={listItems}
          keyExtractor={(item) => item.key}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 16) + 24,
          }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          onEndReached={onLoadMore}
          onEndReachedThreshold={0.3}
          ListHeaderComponent={
            searching ? (
              <SearchSummaryPanel
                summary={summary}
                loading={summaryLoading}
                selectedMonth={selectedMonth}
                onPickMonth={pickMonth}
              />
            ) : null
          }
          ListFooterComponent={
            loadingMore ? (
              <View className="py-4 items-center">
                <ActivityIndicator size="small" color={C.primary} />
              </View>
            ) : hasNextPage ? (
              <View className="py-3 items-center gap-1">
                <DynamicIcon
                  name="chevrons-down"
                  size={16}
                  color={C.outlineVariant}
                />
                <Text style={{ fontSize: 11, color: C.outlineVariant }}>
                  Scroll for more
                </Text>
              </View>
            ) : null
          }
          renderItem={({ item, index }) => {
            if (item.kind === "month") return <MonthHeader month={item.month} />;
            if (item.kind === "header")
              return <DateHeader title={item.title} weekday={item.weekday} />;
            if (item.kind === "summary")
              return <DaySummaryRow summary={item.summary} />;

            const t = item.transaction;

            if (!groupByDate) {
              // Flat mode — each row is its own standalone card
              return (
                <View className="mx-4 mb-1.5 rounded-2xl bg-surface-mid overflow-hidden">
                  <TransactionRow
                    transaction={t}
                    openRef={openSwipeable}
                    onPress={() => router.push(`/transactions/${t.id}`)}
                    onEdit={() => router.push(`/transactions/${t.id}/edit`)}
                    onDelete={() => handleDelete(t)}
                    showDate={item.showDate}
                  />
                </View>
              );
            }

            const prevItem = listItems[index - 1];
            const nextItem = listItems[index + 1];
            const isFirst = !prevItem || prevItem.kind === "header";
            // The day's summary strip closes the card below the last row.
            const isLast = !nextItem || nextItem.kind === "header";

            return (
              <View
                className="mx-4 bg-surface-mid overflow-hidden"
                style={{
                  borderTopLeftRadius: isFirst ? 16 : 0,
                  borderTopRightRadius: isFirst ? 16 : 0,
                  borderBottomLeftRadius: isLast ? 16 : 0,
                  borderBottomRightRadius: isLast ? 16 : 0,
                }}
              >
                {!isFirst && (
                  <View
                    className="mx-4"
                    style={{
                      height: 1,
                      backgroundColor: C.outlineVariant + "33",
                    }}
                  />
                )}
                <TransactionRow
                  transaction={t}
                  openRef={openSwipeable}
                  onPress={() => router.push(`/transactions/${t.id}`)}
                  onEdit={() => router.push(`/transactions/${t.id}/edit`)}
                  onDelete={() => handleDelete(t)}
                />
              </View>
            );
          }}
        />
      )}

      {/* Sheets */}
      <SortSheet
        visible={showSort}
        sort={sort}
        onApply={setSort}
        onClose={() => setShowSort(false)}
      />
      <FilterSheet
        visible={showFilter}
        filter={filter}
        onApply={setFilter}
        onClose={() => setShowFilter(false)}
      />
    </View>
  );
}
