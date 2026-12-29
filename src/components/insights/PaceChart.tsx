import React from "react";
import { View } from "react-native";
import Svg, { Circle, Line, Path, Text as SvgText } from "react-native-svg";
import { compactNumber, cumPath, niceMax } from "../../lib/insights";
import type { InsightsBoard } from "../../services/gql/analytics/insightsBoard.service";
import { useColors } from "../../theme/colors";
import { Legend, useMeasuredWidth } from "./InsightCard";

type Pace = NonNullable<InsightsBoard["pace"]>;

const H = 150;
const AXIS_W = 34;
const BOTTOM = 16;

/**
 * Cumulative spend by day of month: this month (solid), the compare period (dashed),
 * the usual month (dotted) and a dashed projection to month end.
 */
export function PaceChart({
  pace,
  monthDays,
  label,
  compareLabel,
}: {
  pace: Pace;
  monthDays: number;
  /** Legend name for the period's own line, e.g. "Dec 2026". */
  label: string;
  compareLabel?: string | null;
}) {
  const C = useColors();
  const [width, onLayout] = useMeasuredWidth();
  const usual = pace.usualDays ?? [];
  const xMax = Math.max(
    monthDays,
    ...pace.days.map((d) => d.day),
    ...pace.compareDays.map((d) => d.day),
    ...usual.map((d) => d.day),
    1,
  );
  const yMax = niceMax(
    Math.max(
      ...pace.days.map((d) => d.cum),
      ...pace.compareDays.map((d) => d.cum),
      ...usual.map((d) => d.cum),
      pace.projected ?? 0,
      1,
    ),
  );
  const plotW = Math.max(0, width - AXIS_W);
  const plotH = H - BOTTOM;
  const last = pace.days[pace.days.length - 1];
  const sx = (d: number) => AXIS_W + (xMax <= 1 ? 0 : ((d - 1) / (xMax - 1)) * plotW);
  const sy = (v: number) => plotH - (Math.max(0, v) / yMax) * plotH;
  const shift = (d: string) => (d ? `translate(${AXIS_W} 0)` : undefined);

  const own = cumPath(pace.days, xMax, yMax, plotW, plotH);
  const cmp = cumPath(pace.compareDays, xMax, yMax, plotW, plotH);
  const usualD = cumPath(usual, xMax, yMax, plotW, plotH);

  return (
    <View className="gap-2">
      <View onLayout={onLayout} style={{ height: H }}>
        {width > 0 && (
          <Svg width={width} height={H}>
            {[0, 0.5, 1].map((f) => (
              <React.Fragment key={f}>
                <Line
                  x1={AXIS_W}
                  x2={width}
                  y1={sy(yMax * f)}
                  y2={sy(yMax * f)}
                  stroke={C.outlineVariant}
                  strokeWidth={f === 0 ? 1 : 0.5}
                  strokeDasharray={f === 0 ? undefined : "3 4"}
                />
                <SvgText
                  x={AXIS_W - 6}
                  y={sy(yMax * f) + 3}
                  fontSize={9}
                  fill={C.onSurfaceVariant}
                  textAnchor="end"
                >
                  {compactNumber(yMax * f)}
                </SvgText>
              </React.Fragment>
            ))}
            {[1, Math.ceil(xMax / 2), xMax].map((d) => (
              <SvgText
                key={`x${d}`}
                x={sx(d)}
                y={H - 3}
                fontSize={9}
                fill={C.onSurfaceVariant}
                textAnchor={d === 1 ? "start" : d === xMax ? "end" : "middle"}
              >
                {String(d)}
              </SvgText>
            ))}
            {usualD ? (
              <Path
                d={usualD}
                transform={shift(usualD)}
                stroke={C.onSurfaceVariant}
                strokeWidth={1.5}
                strokeDasharray="1 4"
                strokeLinecap="round"
                fill="none"
              />
            ) : null}
            {cmp ? (
              <Path
                d={cmp}
                transform={shift(cmp)}
                stroke={C.outline}
                strokeWidth={1.5}
                strokeDasharray="5 4"
                fill="none"
              />
            ) : null}
            {last && pace.projected != null && last.day < xMax ? (
              <Line
                x1={sx(last.day)}
                y1={sy(last.cum)}
                x2={sx(xMax)}
                y2={sy(pace.projected)}
                stroke={C.tertiary}
                strokeOpacity={0.55}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            ) : null}
            {own ? (
              <Path
                d={own}
                transform={shift(own)}
                stroke={C.tertiary}
                strokeWidth={2.25}
                strokeLinejoin="round"
                strokeLinecap="round"
                fill="none"
              />
            ) : null}
            {last ? <Circle cx={sx(last.day)} cy={sy(last.cum)} r={3.5} fill={C.tertiary} /> : null}
          </Svg>
        )}
      </View>
      <Legend
        items={[
          { label, color: C.tertiary },
          ...(pace.compareDays.length ? [{ label: compareLabel ?? "Compare", color: C.outline, dashed: true }] : []),
          ...(usual.length ? [{ label: "Usual", color: C.onSurfaceVariant, dashed: true }] : []),
        ]}
      />
    </View>
  );
}
