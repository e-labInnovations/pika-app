/**
 * Settings → Clean up → Categories: pairs of your categories that mean the same thing
 * (Merge / Keep both), and ones you rarely use (Keep / Archive / Delete when empty).
 */
import React, { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CleanupHeader } from "@/components/cleanup/CleanupHeader";
import { DynamicIcon } from "@/components/Icon";
import { showAlert } from "@/components/ui/AlertDialog";
import { formatRelativeShort } from "@/lib/format-date";
import { useDeleteCategory, useUpdateCategory } from "@/services/gql/categories/categories.service";
import {
  useCategoryCleanup,
  useCategoryCleanupActions,
  type CategoryCleanup,
  type CleanupCategory,
} from "@/services/gql/cleanup/cleanup.service";
import { useColors } from "@/theme/colors";

type Pair = CategoryCleanup["similar"][number];
type Unused = CategoryCleanup["unused"][number];

const uses = (n: number) => `${n} transaction${n === 1 ? "" : "s"}`;

function CategoryChip({ cat }: { cat: CleanupCategory }) {
  const bg = cat.bgColor ?? `${cat.color ?? "#f59e0b"}22`;
  const fg = cat.color ?? "#f59e0b";
  return (
    <View className="flex-1 flex-row items-center gap-2 min-w-0">
      <View className="w-8 h-8 rounded-[10px] items-center justify-center" style={{ backgroundColor: bg }}>
        <DynamicIcon name={cat.icon ?? "folder"} size={15} color={fg} />
      </View>
      <View className="flex-1 min-w-0">
        <Text className="text-[13px] font-semibold text-on-surface" numberOfLines={1}>
          {cat.name}
        </Text>
        <Text className="text-[11px] text-on-surface-variant" numberOfLines={1}>
          {cat.parent ? `${cat.parent.name} · ` : ""}
          {uses(cat.count)}
        </Text>
      </View>
    </View>
  );
}

function Button({ label, onPress, disabled, tone = "plain" }: { label: string; onPress: () => void; disabled?: boolean; tone?: "plain" | "primary" | "danger" }) {
  const C = useColors();
  const bg = tone === "primary" ? C.primaryBright : tone === "danger" ? "#ef444422" : `${C.outlineVariant}33`;
  const fg = tone === "primary" ? "#fff" : tone === "danger" ? "#ef4444" : C.onSurfaceVariant;
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.75} className="px-3 py-1.5 rounded-lg" style={{ backgroundColor: bg, opacity: disabled ? 0.6 : 1 }}>
      <Text className="text-[12px] font-semibold" style={{ color: fg }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const unusedText = (c: Unused) =>
  c.reason === "never-used"
    ? "Never used"
    : c.reason === "not-recent"
      ? `Last used ${c.lastUsed ? formatRelativeShort(new Date(c.lastUsed)) : "long ago"}`
      : `Used ${c.count === 1 ? "once" : `${c.count} times`}`;

export default function CategoryCleanupScreen() {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const { cleanup, loading, error, refetch } = useCategoryCleanup();
  const { mergeCategories, keepCategories } = useCategoryCleanupActions();
  const { updateCategory } = useUpdateCategory();
  const { deleteCategory } = useDeleteCategory();
  const [busy, setBusy] = useState<string | null>(null);
  const [swapped, setSwapped] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const run = async (key: string, fn: () => Promise<unknown>, failTitle: string, after?: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      await after?.();
    } catch (err: any) {
      showAlert({ title: failTitle, message: err?.message ?? "Something went wrong." });
    } finally {
      setBusy(null);
    }
  };

  const pairKey = (p: Pair) => `${p.from.id}|${p.into.id}`;
  const direction = (p: Pair) => (swapped.includes(pairKey(p)) ? { from: p.into, into: p.from } : { from: p.from, into: p.into });

  const merge = (p: Pair) => {
    const { from, into } = direction(p);
    showAlert({
      title: `Merge into ${into.name}?`,
      message: `${uses(from.count)}, reminders and budgets in "${from.name}" move to "${into.name}", then "${from.name}" is deleted.`,
      buttons: [
        { text: "Cancel", style: "cancel" },
        { text: "Merge", onPress: () => run(pairKey(p), () => mergeCategories(from.id, into.id), "Could not merge") },
      ],
    });
  };

  const archive = (c: Unused) =>
    run(c.id, () => updateCategory({ id: c.id, data: { isActive: false } }), "Could not archive", refetch);

  const remove = (c: Unused) =>
    showAlert({
      title: `Delete ${c.name}?`,
      message: "It has no transactions, so nothing else changes.",
      buttons: [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => run(c.id, () => deleteCategory(c.id), "Could not delete", refetch) },
      ],
    });

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const similar = cleanup?.similar ?? [];
  const unused = cleanup?.unused ?? [];

  return (
    <View className="flex-1 bg-surface">
      <CleanupHeader title="Categories" />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16) + 24, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
      >
        {loading && !cleanup ? (
          <ActivityIndicator color={C.primary} />
        ) : error && !cleanup ? (
          <Text className="text-[13px] text-on-surface-variant px-1">Could not load: {error.message}</Text>
        ) : !similar.length && !unused.length ? (
          <View className="items-center gap-2 rounded-2xl bg-surface-mid p-6">
            <DynamicIcon name="check" size={22} color={C.primary} />
            <Text className="text-[14px] font-semibold text-on-surface">Your categories look tidy</Text>
          </View>
        ) : null}

        {similar.length > 0 && (
          <View className="rounded-2xl bg-surface-mid p-4 gap-3">
            <View className="flex-row items-center gap-2">
              <DynamicIcon name="git-merge" size={15} color={C.primaryBright} />
              <Text className="flex-1 text-[14px] font-semibold text-on-surface">Same meaning</Text>
            </View>
            <Text className="text-[12px] text-on-surface-variant">
              These look like the same thing. Merging moves everything into one; tap the arrow to merge the other way.
            </Text>
            {similar.map((p, n) => {
              const { from, into } = direction(p);
              const key = pairKey(p);
              return (
                <View key={key} className="gap-2">
                  {n > 0 && <View className="h-px" style={{ backgroundColor: `${C.outlineVariant}44` }} />}
                  <View className="flex-row items-center gap-2">
                    <CategoryChip cat={from} />
                    <TouchableOpacity
                      hitSlop={8}
                      onPress={() => setSwapped((s) => (s.includes(key) ? s.filter((x) => x !== key) : [...s, key]))}
                      className="w-7 h-7 rounded-full items-center justify-center"
                      style={{ backgroundColor: `${C.outlineVariant}33` }}
                    >
                      <DynamicIcon name="arrow-right" size={14} color={C.onSurfaceVariant} />
                    </TouchableOpacity>
                    <CategoryChip cat={into} />
                  </View>
                  <View className="flex-row gap-2 items-center">
                    <Button label="Keep both" disabled={busy === key} onPress={() => run(key, () => keepCategories([p.from.id, p.into.id]), "Could not save")} />
                    <Button label={`Merge into ${into.name}`} tone="primary" disabled={busy === key} onPress={() => merge(p)} />
                    {busy === key && <ActivityIndicator size="small" color={C.primary} />}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {unused.length > 0 && (
          <View className="rounded-2xl bg-surface-mid p-4 gap-3">
            <View className="flex-row items-center gap-2">
              <DynamicIcon name="archive" size={15} color={C.primaryBright} />
              <Text className="flex-1 text-[14px] font-semibold text-on-surface">Rarely used</Text>
            </View>
            <Text className="text-[12px] text-on-surface-variant">
              Archived categories stop showing in pickers; reports and search still count them.
            </Text>
            {unused.map((c, n) => (
              <View key={c.id} className="gap-2">
                {n > 0 && <View className="h-px" style={{ backgroundColor: `${C.outlineVariant}44` }} />}
                <View className="flex-row items-center gap-2">
                  <CategoryChip cat={c} />
                  <Text className="text-[11px] text-on-surface-variant">{unusedText(c)}</Text>
                </View>
                <View className="flex-row gap-2 items-center">
                  <Button label="Keep" disabled={busy === c.id} onPress={() => run(c.id, () => keepCategories([c.id]), "Could not save")} />
                  <Button label="Archive" tone="primary" disabled={busy === c.id} onPress={() => archive(c)} />
                  {c.canDelete && <Button label="Delete" tone="danger" disabled={busy === c.id} onPress={() => remove(c)} />}
                  {busy === c.id && <ActivityIndicator size="small" color={C.primary} />}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
