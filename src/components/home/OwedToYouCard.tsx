/**
 * Home: the three people who owe you most, how long it has been open, the total, and a way to
 * the People tab. Amounts follow the balance eye. Nothing when nobody owes you.
 */
import { router } from "expo-router";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { UserAvatar } from "../UserAvatar";
import { useFormatMoney } from "../../lib/format-currency";
import { openFor } from "../../lib/person-share";
import { useGetPeople } from "../../services/gql/people/people.service";
import { useColors } from "../../theme/colors";

const DOTS = "••••";
const AMBER = "#f59e0b";
const DAY = 86_400_000;

export function OwedToYouCard({ showBalance }: { showBalance: boolean }) {
  const C = useColors();
  const fmt = useFormatMoney();
  // Same variables as the People tab, so they share the cache.
  const { people } = useGetPeople({ limit: 100, sort: "name" });

  // Backend rule: balance < 0 → they owe you.
  const owing = (people ?? [])
    .filter((p): p is NonNullable<typeof p> => !!p && (p.balance ?? 0) < 0)
    .sort((a, b) => (a.balance ?? 0) - (b.balance ?? 0));
  if (!owing.length) return null;
  const total = owing.reduce((s, p) => s + Math.abs(p.balance ?? 0), 0);

  return (
    <View className="rounded-[20px] bg-surface-mid p-4" style={{ gap: 4 }}>
      <View className="flex-row items-center justify-between pb-1.5">
        <Text className="text-[16px] font-bold text-on-surface" accessibilityRole="header">
          Owed to you
        </Text>
        <Text className="text-[13px] text-on-surface-variant">{showBalance ? fmt(total) : DOTS}</Text>
      </View>
      {owing.slice(0, 3).map((p) => {
        const age = openFor(p.openSince);
        const days = p.openSince ? (Date.now() - new Date(p.openSince).getTime()) / DAY : 0;
        const ageColor = days >= 180 ? C.tertiary : days >= 60 ? AMBER : C.onSurfaceVariant;
        const amount = showBalance ? fmt(Math.abs(p.balance ?? 0)) : DOTS;
        return (
          <TouchableOpacity
            key={p.id}
            onPress={() => router.push(`/people/${p.id}`)}
            activeOpacity={0.7}
            accessibilityLabel={`${p.name} owes you ${showBalance ? amount : "hidden amount"}${age ? `, for ${age}` : ""}`}
            className="flex-row items-center gap-3"
            style={{ minHeight: 52 }}
          >
            <UserAvatar id={p.id} name={p.name} avatarUrl={p.avatar?.url} size={36} />
            <View className="flex-1 min-w-0" style={{ gap: 2 }}>
              <Text className="text-[14px] font-semibold text-on-surface" numberOfLines={1}>
                {p.name}
              </Text>
              {age ? (
                <Text className="text-[12px]" style={{ color: ageColor }}>
                  {age === "today" ? "Since today" : age}
                </Text>
              ) : null}
            </View>
            <Text className="text-[14px] font-bold" style={{ color: C.secondary }}>
              {amount}
            </Text>
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity
        onPress={() => router.navigate("/people")}
        activeOpacity={0.8}
        accessibilityRole="button"
        className="mt-1.5 items-center justify-center rounded-[14px] bg-surface-high"
        style={{ minHeight: 44 }}
      >
        <Text className="text-[14px] font-bold" style={{ color: C.primary }}>
          {owing.length === 1 ? "Open People" : `All ${owing.length} people`}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
