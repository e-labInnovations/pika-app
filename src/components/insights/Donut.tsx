import React from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { arcPath, donutAngles } from "../../lib/insights";
import { useColors } from "../../theme/colors";

/** Ring chart with a label in the middle. Segments may be tapped. */
export function Donut({
  segments,
  size = 132,
  thickness = 18,
  centerTop,
  centerBottom,
  onPressSegment,
}: {
  segments: { value: number; color: string }[];
  size?: number;
  thickness?: number;
  centerTop?: string;
  centerBottom?: string;
  onPressSegment?: (index: number) => void;
}) {
  const C = useColors();
  const r = size / 2;
  const angles = donutAngles(segments.map((s) => s.value));
  // A hair of gap between segments when there are several.
  const gap = angles.length > 1 ? 0.012 : 0;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        {angles.length === 0 ? (
          <Circle cx={r} cy={r} r={r - thickness / 2} stroke={C.surfaceHigh} strokeWidth={thickness} fill="none" />
        ) : (
          angles.map((a) => (
            <Path
              key={a.index}
              d={arcPath(r, r, r, r - thickness, a.start + gap, Math.max(a.start + gap, a.end - gap))}
              fill={segments[a.index].color}
              onPress={onPressSegment ? () => onPressSegment(a.index) : undefined}
            />
          ))
        )}
      </Svg>
      <View
        pointerEvents="none"
        style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", padding: thickness + 4 }}
      >
        {centerTop ? (
          <Text className="text-[14px] font-black text-on-surface" numberOfLines={1} adjustsFontSizeToFit>
            {centerTop}
          </Text>
        ) : null}
        {centerBottom ? (
          <Text className="text-[10px] font-semibold text-on-surface-variant" numberOfLines={1}>
            {centerBottom}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
