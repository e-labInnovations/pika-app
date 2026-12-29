import React from "react";
import { View } from "react-native";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";
import { compactNumber, niceMax } from "../../lib/insights";
import { useColors } from "../../theme/colors";
import { useMeasuredWidth } from "./InsightCard";

export type BarGroup = { key: string; label: string; a: number | null; b: number | null };

const AXIS_W = 34;
const BOTTOM = 16;

/**
 * Two bars per group (e.g. out/in per month, this year/last year), a round y-axis top and
 * one tap target per group. A null value draws no bar (future month, no data).
 */
export function GroupedBars({
  groups,
  colorA,
  colorB,
  height = 150,
  highlight,
  onPressGroup,
}: {
  groups: BarGroup[];
  colorA: string;
  colorB: string;
  height?: number;
  /** Group index drawn at full opacity; others dimmed. None → all full. */
  highlight?: number | null;
  onPressGroup?: (index: number) => void;
}) {
  const C = useColors();
  const [width, onLayout] = useMeasuredWidth();
  const max = niceMax(Math.max(1, ...groups.flatMap((g) => [g.a ?? 0, g.b ?? 0])));
  const plotW = Math.max(0, width - AXIS_W);
  const plotH = height - BOTTOM;
  const slot = groups.length ? plotW / groups.length : 0;
  const barW = Math.max(2, Math.min(12, (slot - 4) / 2));
  const y = (v: number) => plotH - (Math.max(0, v) / max) * plotH;
  // Label every month when there is room, else every other one.
  const labelEvery = slot < 22 ? 2 : 1;

  return (
    <View onLayout={onLayout} style={{ height }}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {[0, 0.5, 1].map((f) => (
            <React.Fragment key={f}>
              <Line
                x1={AXIS_W}
                x2={width}
                y1={y(max * f)}
                y2={y(max * f)}
                stroke={C.outlineVariant}
                strokeWidth={f === 0 ? 1 : 0.5}
                strokeDasharray={f === 0 ? undefined : "3 4"}
              />
              <SvgText x={AXIS_W - 6} y={y(max * f) + 3} fontSize={9} fill={C.onSurfaceVariant} textAnchor="end">
                {compactNumber(max * f)}
              </SvgText>
            </React.Fragment>
          ))}
          {groups.map((g, i) => {
            const cx = AXIS_W + slot * i + slot / 2;
            const dim = highlight != null && highlight !== i ? 0.45 : 1;
            return (
              <React.Fragment key={g.key}>
                {g.a != null && g.a > 0 ? (
                  <Rect
                    x={cx - barW - 1}
                    y={y(g.a)}
                    width={barW}
                    height={plotH - y(g.a)}
                    rx={Math.min(3, barW / 2)}
                    fill={colorA}
                    opacity={dim}
                  />
                ) : null}
                {g.b != null && g.b > 0 ? (
                  <Rect
                    x={cx + 1}
                    y={y(g.b)}
                    width={barW}
                    height={plotH - y(g.b)}
                    rx={Math.min(3, barW / 2)}
                    fill={colorB}
                    opacity={dim}
                  />
                ) : null}
                {(groups.length - 1 - i) % labelEvery === 0 ? (
                  <SvgText
                    x={cx}
                    y={height - 3}
                    fontSize={9}
                    fill={highlight === i ? C.onSurface : C.onSurfaceVariant}
                    fontWeight={highlight === i ? "700" : "400"}
                    textAnchor="middle"
                  >
                    {g.label}
                  </SvgText>
                ) : null}
                {onPressGroup ? (
                  <Rect
                    x={AXIS_W + slot * i}
                    y={0}
                    width={slot}
                    height={height}
                    fill={C.onSurface}
                    fillOpacity={0.001}
                    onPress={() => onPressGroup(i)}
                  />
                ) : null}
              </React.Fragment>
            );
          })}
        </Svg>
      )}
    </View>
  );
}
