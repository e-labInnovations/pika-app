/**
 * Home: the single top note for this month (the full list lives in Insights, "Notes for <Month>").
 * Same data, filter and dismissals as Insights (shared SecureStore key), so ✕ here hides it there too
 * until next month. Tap it to see its transactions in History.
 */
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../Icon";
import { isUsefulNote, openNote, useDismissedNotes } from "../insights/MonthNotes";
import { useInsights } from "../../services/gql/search/search.service";
import { useColors } from "../../theme/colors";

export function HomeTip() {
  const C = useColors();
  const { insights } = useInsights();
  const { dismissed, dismiss } = useDismissedNotes();

  if (dismissed === null) return null;
  const tip = insights.find((i) => isUsefulNote(i) && !dismissed.includes(i.key));
  if (!tip) return null;


  const tone =
    tip.tone === "warn"
      ? { icon: "trending-up", color: C.tertiary }
      : tip.tone === "good"
        ? { icon: "trending-down", color: C.secondary }
        : { icon: "lightbulb", color: C.primary };

  return (
    <TouchableOpacity
      onPress={() => openNote(tip)}
      activeOpacity={0.8}
      accessibilityLabel={`${tip.title}. ${tip.message}`}
      className="flex-row items-start gap-3 rounded-2xl py-3 pl-3.5 pr-1"
      style={{ backgroundColor: `${tone.color}1a` }}
    >
      <View className="w-8 h-8 rounded-[10px] items-center justify-center" style={{ backgroundColor: `${tone.color}2e` }}>
        <DynamicIcon name={tone.icon} size={16} color={tone.color} strokeWidth={2} />
      </View>
      <View className="flex-1" style={{ gap: 2 }}>
        <Text className="text-[14px] font-bold text-on-surface" numberOfLines={1}>
          {tip.title}
        </Text>
        <Text className="text-[12px] text-on-surface-variant leading-4">{tip.message}</Text>
      </View>
      <TouchableOpacity
        onPress={() => dismiss(tip.key)}
        className="w-11 h-11 items-center justify-center -my-2"
        accessibilityRole="button"
        accessibilityLabel="Hide this note until next month"
      >
        <DynamicIcon name="x" size={16} color={C.onSurfaceVariant} />
      </TouchableOpacity>
    </TouchableOpacity>
  );
}
