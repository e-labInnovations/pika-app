import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Divider, PanelButton, type NeedsRow } from "./shared";
import { showAlert } from "../../ui/AlertDialog";
import { useSmsLookups } from "../../sms/preview";
import { useColors } from "../../../theme/colors";
import { useFormatMoney } from "../../../lib/format-currency";
import {
  useCategoryReview,
  useUpdateTransaction,
  type CategoryReviewItem,
} from "../../../services/gql/transactions/transactions.service";

// Transactions the user chose to keep as they are. Same key as CategoryReviewCard.
const KEPT_KEY = "category_review_kept";
const KEPT_MAX = 40;

/** "Check categories" (was CategoryReviewCard): transactions filed unlike similar ones, with Keep / Move. */
export function useCategoryReviewRows(): NeedsRow[] {
  const C = useColors();
  const fmt = useFormatMoney();
  const find = useSmsLookups();
  const { items, refetch } = useCategoryReview();
  const { updateTransaction } = useUpdateTransaction();
  const [kept, setKept] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(KEPT_KEY)
      .then((v) => setKept(v ? JSON.parse(v) : []))
      .catch(() => setKept([]));
  }, []);

  if (kept === null) return [];
  const keyOf = (i: CategoryReviewItem) => i.transactions[0].id;
  const visible = items.filter(
    (i) => i.transactions.length && !kept.includes(keyOf(i)) && find.category(i.current) && find.category(i.suggested),
  );
  if (!visible.length) return [];

  const keep = (i: CategoryReviewItem) => {
    const next = [...i.transactions.map((t) => t.id), ...kept].slice(0, KEPT_MAX);
    setKept(next);
    SecureStore.setItemAsync(KEPT_KEY, JSON.stringify(next)).catch(() => {});
  };

  const move = async (i: CategoryReviewItem) => {
    setBusy(keyOf(i));
    try {
      for (const t of i.transactions) await updateTransaction({ id: t.id, data: { category: i.suggested } });
      await refetch();
    } catch (err: any) {
      showAlert({ title: "Could not move", message: err?.message ?? "Something went wrong." });
    } finally {
      setBusy(null);
    }
  };

  return [
    {
      key: "category-review",
      icon: "folder",
      color: "#8b5cf6",
      title: `Check categories · ${visible.length}`,
      subtitle: "Filed unlike similar ones",
      cta: "Review",
      ctaLabel: "Review categories",
      panel: (
        <View className="gap-3">
          {visible.map((i, n) => {
            const first = i.transactions[0];
            const count = i.transactions.length;
            return (
              <View key={keyOf(i)} className="gap-2">
                {n > 0 && <Divider />}
                <TouchableOpacity activeOpacity={0.7} onPress={() => router.push(`/transactions/${first.id}`)}>
                  <Text className="text-[14px] text-on-surface" numberOfLines={1}>
                    {first.title}
                    {count > 1 ? ` ×${count}` : ` · ${fmt(parseFloat(first.amount))}`}
                  </Text>
                  <Text className="text-[12px] text-on-surface-variant" numberOfLines={1}>
                    In {find.category(i.current)!.name}; similar ones are in{" "}
                    <Text className="font-semibold" style={{ color: C.onSurface }}>
                      {find.category(i.suggested)!.name}
                    </Text>
                  </Text>
                </TouchableOpacity>
                <View className="flex-row gap-2">
                  <PanelButton label="Keep" variant="muted" flex disabled={busy === keyOf(i)} onPress={() => keep(i)} />
                  <PanelButton
                    label={`Move${count > 1 ? ` all ${count}` : ""}`}
                    variant="primary"
                    flex
                    busy={busy === keyOf(i)}
                    onPress={() => move(i)}
                  />
                </View>
              </View>
            );
          })}
        </View>
      ),
    },
  ];
}
