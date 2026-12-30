/**
 * "Notes for <Month>": everything the server flags this month (category above/below usual,
 * spending pace, a large expense, a new payee). Same data and dismissals as Home's tip
 * (shared SecureStore key), so hiding a note in either place hides it in both until next month.
 * Tap a note to see its transactions in History.
 */
import * as SecureStore from "expo-secure-store";
import { router, useFocusEffect } from "expo-router";
import React, { useCallback, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../Icon";
import { InsightCard } from "./InsightCard";
import { useInsights, type Insight } from "../../services/gql/search/search.service";
import { useColors } from "../../theme/colors";

/** Hidden notes, shared by Home's tip and this list. */
const DISMISSED_KEY = "pika_dismissed_insights";

async function readDismissed(): Promise<string[]> {
  try {
    const v = await SecureStore.getItemAsync(DISMISSED_KEY);
    return v ? (JSON.parse(v) as string[]) : [];
  } catch {
    return [];
  }
}

/**
 * Hidden note keys. Re-read whenever the screen comes into focus (Home stays mounted under
 * Insights), and merged with what is stored at the moment of hiding, so hiding a note on
 * one screen never undoes a hide made on the other.
 */
export function useDismissedNotes() {
  const [dismissed, setDismissed] = useState<string[] | null>(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      readDismissed().then((d) => live && setDismissed(d));
      return () => {
        live = false;
      };
    }, []),
  );
  const dismiss = useCallback(async (key: string) => {
    // Keep only this month's keys plus the new one, so the list never grows.
    const month = key.slice(-7);
    setDismissed((cur) => [...(cur ?? []).filter((k) => k.endsWith(month) && k !== key), key]);
    const stored = await readDismissed();
    const next = [...stored.filter((k) => k.endsWith(month) && k !== key), key];
    setDismissed(next);
    SecureStore.setItemAsync(DISMISSED_KEY, JSON.stringify(next)).catch(() => {});
  }, []);
  return { dismissed, dismiss };
}

/** Open a note's transactions in History, replacing any filters already set there. */
export function openNote(i: Insight) {
  router.push({
    pathname: "/transactions",
    params: {
      dateFrom: i.filter.dateFrom,
      dateTo: i.filter.dateTo,
      ...(i.filter.categories?.length ? { categoryId: i.filter.categories.join(",") } : {}),
      ...(i.filter.query ? { q: i.filter.query } : {}),
      drill: String(Date.now()),
    },
  });
}

/** "Rent is down, ₹0 this month" before rent is due says nothing; drop it. */
export function isUsefulNote(i: Insight): boolean {
  return !(i.kind === "category_down" && !(i.amount > 0));
}

export function MonthNotes() {
  const C = useColors();
  const { insights } = useInsights();
  const { dismissed, dismiss } = useDismissedNotes();

  if (dismissed === null) return null;
  const visible = insights.filter((i) => isUsefulNote(i) && !dismissed.includes(i.key));
  if (!visible.length) return null;

  const tones = {
    warn: { icon: "trending-up", color: C.tertiary },
    good: { icon: "trending-down", color: C.secondary },
    info: { icon: "sparkles", color: C.primary },
  } as const;
  const monthName = new Date().toLocaleString("en-US", { month: "long" });

  return (
    <InsightCard title={`Notes for ${monthName}`}>
      <View className="gap-2">
        {visible.map((i) => {
          const tone = tones[i.tone] ?? tones.info;
          return (
            <TouchableOpacity
              key={i.key}
              onPress={() => openNote(i)}
              activeOpacity={0.75}
              className="flex-row items-start gap-3 rounded-[14px] px-3 py-2.5 bg-surface-high"
            >
              <View
                className="w-7 h-7 rounded-full items-center justify-center"
                style={{ backgroundColor: `${tone.color}26` }}
              >
                <DynamicIcon name={tone.icon} size={13} color={tone.color} />
              </View>
              <View className="flex-1" style={{ gap: 2 }}>
                <Text className="text-[13px] font-semibold text-on-surface" numberOfLines={1}>
                  {i.title}
                </Text>
                <Text className="text-[12px] text-on-surface-variant leading-4">{i.message}</Text>
              </View>
              <TouchableOpacity onPress={() => dismiss(i.key)} hitSlop={8} accessibilityLabel="Hide until next month">
                <DynamicIcon name="x" size={14} color={C.onSurfaceVariant} />
              </TouchableOpacity>
            </TouchableOpacity>
          );
        })}
      </View>
    </InsightCard>
  );
}
