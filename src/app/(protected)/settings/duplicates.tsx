/**
 * Settings → Clean up → Duplicates: payments that look recorded twice, side by side.
 * "Keep this one" keeps it (filling in a note, tags or person it lacks from the others)
 * and moves the others to the trash; "Not duplicates" stops offering the group.
 */
import { router } from "expo-router";
import React, { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CleanupHeader } from "@/components/cleanup/CleanupHeader";
import { DynamicIcon } from "@/components/Icon";
import { showAlert } from "@/components/ui/AlertDialog";
import { useFormatMoney } from "@/lib/format-currency";
import {
  useDuplicateActions,
  useDuplicateGroups,
  type DuplicateGroup,
  type DuplicateItem,
} from "@/services/gql/cleanup/cleanup.service";
import { useColors } from "@/theme/colors";

const REASON: Record<DuplicateGroup["reason"], string> = {
  reference: "Same bank reference",
  "same-time": "Same amount, recorded minutes apart",
  "sms-and-hand": "A bank SMS and a hand entry for the same amount",
  "similar-title": "Same amount and a similar title",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "2-digit", hour: "numeric", minute: "2-digit" });

function Detail({ icon, text }: { icon: string; text: string }) {
  const C = useColors();
  return (
    <View className="flex-row items-center gap-1.5">
      <DynamicIcon name={icon} size={12} color={C.onSurfaceVariant} />
      <Text className="flex-1 text-[12px] text-on-surface-variant" numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function ItemCard({ item, busy, onKeep }: { item: DuplicateItem; busy: boolean; onKeep: () => void }) {
  const C = useColors();
  const fmt = useFormatMoney();
  const sms = item.source === "sms";
  const cat = item.category;
  const account = item.toAccount ? `${item.account?.name ?? "?"} → ${item.toAccount.name}` : item.account?.name;
  return (
    <View className="flex-1 rounded-xl bg-surface-low p-3 gap-2" style={{ minWidth: 140 }}>
      <View className="flex-row items-center gap-1.5 self-start rounded-full px-2 py-0.5" style={{ backgroundColor: sms ? `${C.primary}22` : `${C.outlineVariant}33` }}>
        <DynamicIcon name={sms ? "message-square-text" : "hand"} size={11} color={sms ? C.primary : C.onSurfaceVariant} />
        <Text className="text-[11px] font-semibold" style={{ color: sms ? C.primary : C.onSurfaceVariant }}>
          {sms ? "Bank SMS" : "By hand"}
        </Text>
      </View>

      <TouchableOpacity activeOpacity={0.7} onPress={() => router.push(`/transactions/${item.id}`)}>
        <Text className="text-[14px] font-semibold text-on-surface" numberOfLines={2}>
          {item.title || "Untitled"}
        </Text>
        <Text className="text-[15px] font-bold text-on-surface mt-0.5">{fmt(parseFloat(item.amount))}</Text>
      </TouchableOpacity>

      <View className="gap-1">
        <Detail icon="calendar" text={when(item.date)} />
        {account ? <Detail icon="wallet" text={account} /> : null}
        {cat ? (
          <View className="flex-row items-center gap-1.5">
            <View className="w-4 h-4 rounded-[5px] items-center justify-center" style={{ backgroundColor: cat.bgColor ?? `${cat.color ?? "#f59e0b"}22` }}>
              <DynamicIcon name={cat.icon ?? "folder"} size={10} color={cat.color ?? "#f59e0b"} />
            </View>
            <Text className="flex-1 text-[12px] text-on-surface-variant" numberOfLines={1}>
              {cat.name}
            </Text>
          </View>
        ) : null}
        {item.person ? <Detail icon="user" text={item.person.name} /> : null}
        {item.tags ? <Detail icon="tag" text={`${item.tags} tag${item.tags === 1 ? "" : "s"}`} /> : null}
        {item.note ? <Detail icon="sticky-note" text={item.note} /> : null}
      </View>

      <TouchableOpacity
        onPress={onKeep}
        disabled={busy}
        activeOpacity={0.75}
        className="mt-auto items-center rounded-lg py-2"
        style={{ backgroundColor: C.primaryBright }}
      >
        <Text className="text-[12px] font-semibold text-white">Keep this one</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function DuplicatesScreen() {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const { groups, loading, error, refetch } = useDuplicateGroups();
  const { mergeDuplicates, dismissDuplicates } = useDuplicateActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const run = async (key: string, fn: () => Promise<unknown>, failTitle: string) => {
    setBusy(key);
    try {
      await fn();
    } catch (err: any) {
      showAlert({ title: failTitle, message: err?.message ?? "Something went wrong." });
    } finally {
      setBusy(null);
    }
  };

  const keep = (g: DuplicateGroup, item: DuplicateItem) => {
    const others = g.items.filter((i) => i.id !== item.id);
    showAlert({
      title: "Keep this one?",
      message: `"${item.title || "Untitled"}" stays. ${others.length === 1 ? "The other one goes" : `The other ${others.length} go`} to the trash; a note, tags or person it doesn't have are copied over first.`,
      buttons: [
        { text: "Cancel", style: "cancel" },
        {
          text: "Keep",
          onPress: () => run(g.key, () => mergeDuplicates(item.id, others.map((o) => o.id)), "Could not merge"),
        },
      ],
    });
  };

  const notDuplicates = (g: DuplicateGroup) =>
    run(g.key, () => dismissDuplicates(g.items.map((i) => i.id)), "Could not save");

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View className="flex-1 bg-surface">
      <CleanupHeader title="Duplicates" />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16) + 24, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
      >
        <Text className="text-[13px] text-on-surface-variant px-1">
          The same amount recorded twice in the last year, often a bank SMS and an entry you typed. Pick the one to keep.
        </Text>

        {loading && !groups.length ? (
          <ActivityIndicator color={C.primary} />
        ) : error && !groups.length ? (
          <Text className="text-[13px] text-on-surface-variant px-1">Could not load: {error.message}</Text>
        ) : !groups.length ? (
          <View className="items-center gap-2 rounded-2xl bg-surface-mid p-6">
            <DynamicIcon name="check" size={22} color={C.primary} />
            <Text className="text-[14px] font-semibold text-on-surface">No duplicates found</Text>
          </View>
        ) : (
          groups.map((g) => (
            <View key={g.key} className="rounded-2xl bg-surface-mid p-3 gap-3">
              <View className="flex-row items-center gap-2 px-1">
                <DynamicIcon name="copy" size={14} color={C.primaryBright} />
                <Text className="flex-1 text-[12px] font-semibold text-on-surface-variant">{REASON[g.reason] ?? "Looks the same"}</Text>
                {busy === g.key && <ActivityIndicator size="small" color={C.primary} />}
              </View>
              <View className="flex-row flex-wrap gap-2">
                {g.items.map((item) => (
                  <ItemCard key={item.id} item={item} busy={busy === g.key} onKeep={() => keep(g, item)} />
                ))}
              </View>
              <TouchableOpacity
                onPress={() => notDuplicates(g)}
                disabled={busy === g.key}
                activeOpacity={0.75}
                className="items-center rounded-lg py-2"
                style={{ backgroundColor: `${C.outlineVariant}33` }}
              >
                <Text className="text-[12px] font-semibold text-on-surface-variant">Not duplicates</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}
