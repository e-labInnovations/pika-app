import React from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../../Icon";
import { useColors } from "../../../theme/colors";

export const AMBER = "#f59e0b";

/** One "Needs you" row: icon tile, title, subtitle and one call to action. */
export type NeedsRow = {
  key: string;
  icon: string;
  /** Tone of the icon tile. */
  color: string;
  title: string;
  subtitle?: string;
  subtitleColor?: string;
  /** Button text; none = an information-only row. */
  cta?: string;
  /** Spoken label for the CTA when its text alone is vague. */
  ctaLabel?: string;
  busy?: boolean;
  /** Direct action for the CTA. */
  onPress?: () => void;
  /** Inline controls the CTA opens (when there is more than one action). */
  panel?: React.ReactNode;
};

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: "primary" | "soft" | "muted";
  icon?: string;
  busy?: boolean;
  disabled?: boolean;
  flex?: boolean;
  accessibilityLabel?: string;
};

/** Button used inside an opened row: 44px tall, theme colours as the old Home cards. */
export function PanelButton({ label, onPress, variant = "soft", icon, busy, disabled, flex, accessibilityLabel }: ButtonProps) {
  const C = useColors();
  const bg = variant === "primary" ? C.primaryBright : variant === "soft" ? `${C.primary}1f` : `${C.outlineVariant}33`;
  const fg = variant === "primary" ? "#fff" : variant === "soft" ? C.primary : C.onSurfaceVariant;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || busy}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      className={`flex-row items-center justify-center gap-1.5 rounded-xl px-3.5 ${flex ? "flex-1" : ""}`}
      style={{ backgroundColor: bg, minHeight: 44, opacity: disabled ? 0.5 : 1 }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <DynamicIcon name={icon} size={14} color={fg} /> : null}
          <Text className="text-[13px] font-semibold" style={{ color: fg }}>
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/** Plain text action ("Hide", "Ask me later") at the foot of an opened row. */
export function PanelLink({ label, onPress, accessibilityLabel }: { label: string; onPress: () => void; accessibilityLabel?: string }) {
  const C = useColors();
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      className="self-start justify-center"
      style={{ minHeight: 44 }}
    >
      <Text className="text-[13px] font-semibold" style={{ color: C.onSurfaceVariant }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export function Divider() {
  const C = useColors();
  return <View className="h-px" style={{ backgroundColor: `${C.outlineVariant}44` }} />;
}
