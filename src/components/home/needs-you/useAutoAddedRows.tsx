import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { PanelButton, PanelLink, type NeedsRow } from "./shared";
import { showAlert } from "../../ui/AlertDialog";
import { useColors } from "../../../theme/colors";
import { useFormatMoney } from "../../../lib/format-currency";
import { formatRelativeShort } from "../../../lib/format-date";
import { useAutoConfirmedSms, useUndoAutoConfirmedSms } from "../../../services/gql/sms/sms.service";

// Items received before this time were hidden. Same key as AutoAddedCard.
const SEEN_KEY = "auto_added_seen_until";
const WINDOW_MS = 24 * 60 * 60 * 1000;

/** "Added automatically" (was AutoAddedCard): trusted-merchant SMS confirmed in the last day, each with Undo. */
export function useAutoAddedRows(): NeedsRow[] {
  const C = useColors();
  const fmt = useFormatMoney();
  const [since] = useState(() => new Date(Date.now() - WINDOW_MS).toISOString());
  const { items } = useAutoConfirmedSms(since);
  const { undoAutoConfirm } = useUndoAutoConfirmedSms();
  const [seenUntil, setSeenUntil] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(SEEN_KEY)
      .then((v) => setSeenUntil(v ?? ""))
      .catch(() => setSeenUntil(""));
  }, []);

  if (seenUntil === null) return [];
  const visible = items.filter((i) => i.transaction && i.receivedAt > seenUntil);
  if (!visible.length) return [];

  const hide = () => {
    const until = visible[0].receivedAt;
    setSeenUntil(until);
    SecureStore.setItemAsync(SEEN_KEY, until).catch(() => {});
  };

  const undo = async (id: string) => {
    setBusyId(id);
    try {
      await undoAutoConfirm(id);
    } catch (err: any) {
      showAlert({ title: "Could not undo", message: err?.message ?? "Something went wrong." });
    } finally {
      setBusyId(null);
    }
  };

  const summary = visible
    .slice(0, 3)
    .map((i) => `${i.transaction!.title} ${fmt(parseFloat(i.transaction!.amount))}`)
    .join(", ");

  return [
    {
      key: "auto-added",
      icon: "sparkles",
      color: C.primary,
      title: `Added automatically · ${visible.length}`,
      subtitle: summary,
      cta: "Undo…",
      ctaLabel: "Review automatically added transactions",
      panel: (
        <View className="gap-1">
          {visible.map((i) => {
            const tx = i.transaction!;
            const income = tx.type === "income";
            return (
              <View key={i.id} className="flex-row items-center gap-3" style={{ minHeight: 48 }}>
                <TouchableOpacity
                  className="flex-1 justify-center"
                  style={{ minHeight: 44 }}
                  activeOpacity={0.7}
                  onPress={() => router.push(`/transactions/${tx.id}`)}
                  accessibilityLabel={`Open ${tx.title}`}
                >
                  <Text className="text-[14px] text-on-surface" numberOfLines={1}>
                    {tx.title}
                  </Text>
                  <Text className="text-[12px] text-on-surface-variant">{formatRelativeShort(new Date(i.receivedAt))}</Text>
                </TouchableOpacity>
                <Text className="text-[14px] font-bold" style={{ color: income ? "#10b981" : "#ef4444" }}>
                  {income ? "+" : "−"}
                  {fmt(parseFloat(tx.amount))}
                </Text>
                <PanelButton
                  label="Undo"
                  busy={busyId === i.id}
                  onPress={() => undo(i.id)}
                  accessibilityLabel={`Undo ${tx.title}`}
                />
              </View>
            );
          })}
          <PanelLink label="Hide these" onPress={hide} />
        </View>
      ),
    },
  ];
}
