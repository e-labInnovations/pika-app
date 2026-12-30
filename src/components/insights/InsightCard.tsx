import React, { useCallback, useState } from "react";
import { Text, TouchableOpacity, View, type LayoutChangeEvent } from "react-native";
import { DynamicIcon } from "../Icon";
import { useColors } from "../../theme/colors";

/** A board section: small caps title, optional hint on the right, content below. */
export function InsightCard({
  title,
  hint,
  onPressHint,
  right,
  children,
  className,
}: {
  title: string;
  hint?: string;
  onPressHint?: () => void;
  /** Replaces the hint on the right of the title (e.g. a month stepper). */
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const C = useColors();
  return (
    <View className={`rounded-2xl p-4 gap-3 bg-surface-mid ${className ?? ""}`}>
      <View className="flex-row items-center justify-between gap-2">
        <Text
          className="flex-1 text-[10px] font-extrabold tracking-[1.6px] uppercase text-on-surface-variant"
          numberOfLines={1}
        >
          {title}
        </Text>
        {right ? (
          right
        ) : hint ? (
          onPressHint ? (
            <TouchableOpacity onPress={onPressHint} hitSlop={8} className="flex-row items-center gap-0.5">
              <Text className="text-[11px] font-bold text-primary-bright">{hint}</Text>
              <DynamicIcon name="chevron-right" size={12} color={C.primaryBright} />
            </TouchableOpacity>
          ) : (
            <Text className="text-[11px] font-semibold text-on-surface-variant">{hint}</Text>
          )
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Width of a view once laid out (0 before), for sizing SVG charts. */
export function useMeasuredWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [width, setWidth] = useState(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    setWidth((prev) => (prev === w ? prev : w));
  }, []);
  return [width, onLayout];
}

/** Coloured dot + label legend row. `dashed` draws a short dashed line instead of a dot. */
export function Legend({
  items,
}: {
  items: { label: string; color: string; dashed?: boolean }[];
}) {
  return (
    <View className="flex-row flex-wrap items-center gap-x-3.5 gap-y-1">
      {items.map((i) => (
        <View key={i.label} className="flex-row items-center gap-1.5">
          {i.dashed ? (
            <View
              style={{ width: 12, height: 0, borderTopWidth: 2, borderStyle: "dashed", borderColor: i.color }}
            />
          ) : (
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: i.color }} />
          )}
          <Text className="text-[11px] text-on-surface-variant">{i.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** Fallback colours for categories without one. */
export const CHART_PALETTE = ["#4d8eff", "#f59e0b", "#10b981", "#ec4899", "#8b5cf6", "#06b6d4", "#f97316", "#84cc16"];
