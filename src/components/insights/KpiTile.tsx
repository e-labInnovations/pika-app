import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { sparkPath, type Delta } from "../../lib/insights";
import { useColors } from "../../theme/colors";

export function Sparkline({
  values,
  width,
  height,
  color,
}: {
  values: number[];
  width: number;
  height: number;
  color: string;
}) {
  const d = sparkPath(values, width, height);
  if (!d || width <= 0) return <View style={{ width, height }} />;
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={color} strokeWidth={1.75} fill="none" strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

/** One KPI: label, value, ▲▼ delta against the compare period and a 7-month sparkline. */
export function KpiTile({
  label,
  value,
  delta,
  spark,
  sparkColor,
  width,
  onPress,
}: {
  label: string;
  value: string;
  delta: Delta | null;
  spark?: number[] | null;
  sparkColor: string;
  width: number;
  onPress?: () => void;
}) {
  const C = useColors();
  const toneColor =
    delta?.tone === "good" ? C.secondary : delta?.tone === "bad" ? C.tertiary : C.onSurfaceVariant;
  const sparkW = Math.max(0, width - 28);
  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.75 : 1}
      disabled={!onPress}
      onPress={onPress}
      className="rounded-2xl p-3.5 gap-1 bg-surface-mid"
      style={{ width }}
      accessibilityLabel={`${label} ${value}${delta ? `, ${delta.text}` : ""}`}
    >
      <Text className="text-[11px] font-semibold text-on-surface-variant" numberOfLines={1}>
        {label}
      </Text>
      <Text
        className="text-[17px] font-black tracking-[-0.4px] text-on-surface"
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text className="text-[11px] font-bold" style={{ color: toneColor }} numberOfLines={1}>
        {delta ? delta.text : " "}
      </Text>
      {spark && spark.length > 1 ? (
        <View className="mt-1">
          <Sparkline values={spark} width={sparkW} height={22} color={sparkColor} />
        </View>
      ) : (
        <View style={{ height: 26 }} />
      )}
    </TouchableOpacity>
  );
}
