/** Home: the last five transactions; tap one for its detail, "History" for the full list. */
import { router } from "expo-router";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../Icon";
import { Skeleton } from "../ui/Skeleton";
import { useFormatMoney } from "../../lib/format-currency";
import { useGetTransactions } from "../../services/gql/transactions/transactions.service";
import type { TransactionFieldsFragment } from "../../services/gql/types/graphql";
import { useColors } from "../../theme/colors";

const INCOME = "#10b981";
const EXPENSE = "#ef4444";
const TRANSFER = "#6366f1";

function when(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  if (sameDay(d, now)) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (sameDay(d, y)) return "Yesterday";
  return d.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function Row({ t }: { t: TransactionFieldsFragment }) {
  const fmt = useFormatMoney();
  const amount = parseFloat(t.amount);
  const income = t.type === "income";
  const transfer = t.type === "transfer";
  const color = income ? INCOME : transfer ? TRANSFER : EXPENSE;
  const sign = income ? "+" : transfer ? "" : "−";
  const kind = t.category?.name ?? (transfer ? "Transfer" : income ? "Income" : "Expense");
  const account = transfer && t.toAccount ? `${t.account?.name ?? ""} → ${t.toAccount.name}` : (t.account?.name ?? t.paidBy?.name);
  const sub = [kind, account, when(t.date)].filter(Boolean).join(" · ");

  return (
    <TouchableOpacity
      onPress={() => router.push(`/transactions/${t.id}`)}
      activeOpacity={0.7}
      accessibilityLabel={`${t.title}, ${sign}${fmt(Math.abs(amount))}, ${sub}`}
      className="flex-row items-center gap-3"
      style={{ minHeight: 56 }}
    >
      <View
        className="w-10 h-10 rounded-xl items-center justify-center"
        style={{ backgroundColor: t.category?.bgColor ?? `${t.category?.color ?? color}22` }}
      >
        <DynamicIcon
          name={t.category?.icon ?? (transfer ? "arrow-right-left" : "receipt")}
          size={18}
          color={t.category?.color ?? color}
        />
      </View>
      <View className="flex-1 min-w-0" style={{ gap: 2 }}>
        <Text className="text-[14px] font-semibold text-on-surface" numberOfLines={1}>
          {t.title}
        </Text>
        <Text className="text-[12px] text-on-surface-variant" numberOfLines={1}>
          {sub}
        </Text>
      </View>
      <Text className="text-[14px] font-bold" style={{ color }}>
        {sign}
        {fmt(Math.abs(amount))}
      </Text>
    </TouchableOpacity>
  );
}

export function RecentCard() {
  const C = useColors();
  const { transactions, loading } = useGetTransactions({ limit: 5, sort: "-date" });
  const list = (transactions ?? []).filter(Boolean).slice(0, 5);
  if (!loading && !list.length) return null;

  return (
    <View className="rounded-[20px] bg-surface-mid px-4 pt-4 pb-2" style={{ gap: 4 }}>
      <View className="flex-row items-center justify-between pb-1.5">
        <Text className="text-[16px] font-bold text-on-surface" accessibilityRole="header">
          Recent
        </Text>
        <TouchableOpacity
          onPress={() => router.navigate("/transactions")}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Open History"
        >
          <Text className="text-[13px] font-semibold" style={{ color: C.primary }}>
            History
          </Text>
        </TouchableOpacity>
      </View>
      {!list.length
        ? [0, 1, 2].map((i) => (
            <View key={i} className="flex-row items-center gap-3" style={{ minHeight: 56 }}>
              <Skeleton width={40} height={40} radius={12} />
              <View className="flex-1" style={{ gap: 6 }}>
                <Skeleton width="55%" height={13} />
                <Skeleton width="35%" height={10} />
              </View>
            </View>
          ))
        : list.map((t) => <Row key={t.id} t={t} />)}
    </View>
  );
}
