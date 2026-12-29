import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { calendarWeeks, heatLevel, WEEKDAYS_SHORT } from "../../lib/insights";
import { useColors } from "../../theme/colors";
import { useMeasuredWidth } from "./InsightCard";

const LEVEL_OPACITY = [0, 0.22, 0.45, 0.7, 1];

function cellColor(level: number, color: string, empty: string) {
  return level === 0 ? empty : color;
}

/** Weekday × 3-hour slot spend grid (Mon..Sun rows, 8 columns). */
export function HourHeatmap({
  cells,
  slots,
  color,
}: {
  cells: number[][];
  slots: string[];
  color: string;
}) {
  const C = useColors();
  const max = Math.max(0, ...cells.flat());
  const shortSlot = (s: string) => s.split("-")[0];
  return (
    <View className="gap-1">
      {WEEKDAYS_SHORT.map((wd, r) => (
        <View key={wd} className="flex-row items-center gap-1">
          <Text className="w-8 text-[10px] text-on-surface-variant">{wd}</Text>
          {(cells[r] ?? []).map((v, c) => {
            const level = heatLevel(v, max);
            return (
              <View
                key={c}
                className="flex-1 rounded-[4px]"
                style={{
                  height: 16,
                  backgroundColor: cellColor(level, color, C.surfaceHigh),
                  opacity: level === 0 ? 1 : LEVEL_OPACITY[level],
                }}
              />
            );
          })}
        </View>
      ))}
      <View className="flex-row items-center gap-1">
        <View className="w-8" />
        {slots.map((s) => (
          <Text key={s} className="flex-1 text-center text-[9px] text-on-surface-variant">
            {shortSlot(s)}
          </Text>
        ))}
      </View>
    </View>
  );
}

/**
 * GitHub-style calendar: one column per week (Mon..Sun), darker = more spent, outlined =
 * no-spend day. Cells are tappable to open that day in History.
 */
export function CalendarHeatmap({
  days,
  color,
  onPressDay,
}: {
  days: { day: string; out: number }[];
  color: string;
  onPressDay?: (day: string) => void;
}) {
  const C = useColors();
  const [width, onLayout] = useMeasuredWidth();
  const weeks = calendarWeeks(days);
  const max = Math.max(0, ...days.map((d) => d.out));
  const LABEL_W = 14;
  const gap = 2;
  const cell = weeks.length
    ? Math.max(4, Math.floor((width - LABEL_W - gap * (weeks.length - 1)) / weeks.length))
    : 0;

  return (
    <View onLayout={onLayout} className="flex-row" style={{ minHeight: cell * 7 + gap * 6 }}>
      {width > 0 && (
        <>
          <View style={{ width: LABEL_W, gap }}>
            {WEEKDAYS_SHORT.map((wd, i) => (
              <Text
                key={wd}
                style={{ height: cell, lineHeight: cell, fontSize: 8 }}
                className="text-on-surface-variant"
              >
                {i % 2 === 0 ? wd[0] : ""}
              </Text>
            ))}
          </View>
          <View className="flex-row" style={{ gap }}>
            {weeks.map((col, w) => (
              <View key={w} style={{ gap }}>
                {col.map((c, i) => {
                  if (!c) return <View key={i} style={{ width: cell, height: cell }} />;
                  const level = heatLevel(c.out, max);
                  return (
                    <TouchableOpacity
                      key={c.day}
                      activeOpacity={0.6}
                      disabled={!onPressDay}
                      onPress={() => onPressDay?.(c.day)}
                      style={{
                        width: cell,
                        height: cell,
                        borderRadius: 2,
                        backgroundColor: level === 0 ? C.surfaceHigh : color,
                        opacity: level === 0 ? 1 : LEVEL_OPACITY[level],
                      }}
                    />
                  );
                })}
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

/** One bar split into coloured shares (accounts), with nothing when empty. */
export function StackedBar({
  parts,
  height = 14,
}: {
  parts: { key: string; value: number; color: string }[];
  height?: number;
}) {
  const C = useColors();
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  return (
    <View
      className="flex-row overflow-hidden rounded-full"
      style={{ height, backgroundColor: C.surfaceHigh, gap: total > 0 ? 2 : 0 }}
    >
      {total > 0 &&
        parts
          .filter((p) => p.value > 0)
          .map((p) => <View key={p.key} style={{ flex: p.value / total, backgroundColor: p.color }} />)}
    </View>
  );
}
